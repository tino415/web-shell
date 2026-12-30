import { describe, expect, it } from "vitest";
import type { BlockSummary, TerminalSize } from "../../../shared/protocol";
import type { OutputRenderer } from "../output/output-renderer";
import { plainOutput, type RenderedOutput } from "../output/rendered-output";
import { BlockStore, type BlockEnd } from "./block-store.svelte";

class RecordingRenderer implements OutputRenderer {
  readonly rendered: string[] = [];

  async render(data: string, size: TerminalSize): Promise<RenderedOutput> {
    this.rendered.push(data);
    return plainOutput(data, size.cols);
  }
}

const size = { cols: 40, rows: 10 };

function running(id: string, startedAt = 1): BlockSummary {
  return {
    id,
    sessionId: "s1",
    line: `echo ${id}`,
    cwd: "/",
    startedAt,
    size,
    state: { status: "running" },
  };
}

function exited(id: string, startedAt = 1, exitCode = 0): BlockSummary {
  return {
    ...running(id, startedAt),
    state: { status: "exited", exitCode, signal: null, endedAt: startedAt + 5 },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

function storeWithRenderer() {
  const renderer = new RecordingRenderer();
  return { renderer, store: new BlockStore(renderer) };
}

describe("BlockStore", () => {
  it("lists blocks oldest first, whatever order they start in", () => {
    const { store } = storeWithRenderer();
    store.started(running("late", 20));
    store.started(running("early", 10));
    expect(store.blocks.map((block) => block.id)).toEqual(["early", "late"]);
  });

  it("takes a block for ended when it exits or a listing lacks it, not while none has come", () => {
    const { store } = storeWithRenderer();
    expect(store.hasEnded("b")).toBe(false);
    store.attached([running("b"), exited("done")]);
    expect(store.hasEnded("b")).toBe(false);
    expect(store.hasEnded("done")).toBe(true);
    store.attached([]);
    expect(store.hasEnded("b")).toBe(true);
    store.clear();
    expect(store.hasEnded("b")).toBe(false);
  });

  describe("the end of a block", () => {
    const lostOrExit = (end: BlockEnd | "lost") => (end === "lost" ? end : end.exitCode);

    it("is told once the block exits, and at once when it already has", async () => {
      const { store } = storeWithRenderer();
      store.started(running("b"));
      const told = store.endOf("b").then(lostOrExit);
      store.started(running("other", 2));
      store.exited(exited("other", 2, 1));
      await settled();
      store.exited(exited("b", 1, 7));
      expect(await told).toBe(7);
      expect(await store.endOf("b").then(lostOrExit)).toBe(7);
    });

    it("is told when the block ended while the connection was away", async () => {
      const { store } = storeWithRenderer();
      store.started(running("b"));
      const told = store.endOf("b").then(lostOrExit);
      store.attached([exited("b", 1, 3)]);
      expect(await told).toBe(3);
    });

    it("is lost when the block is removed, the session changes or the block is not there", async () => {
      const { store } = storeWithRenderer();
      store.started(running("removed"));
      const removed = store.endOf("removed");
      store.removed("removed");
      expect(await removed).toBe("lost");
      store.started(running("left"));
      const left = store.endOf("left");
      store.clear();
      expect(await left).toBe("lost");
      expect(await store.endOf("never seen")).toBe("lost");
    });
  });

  it("feeds a running block's output to its listeners as it arrives", () => {
    const { store } = storeWithRenderer();
    store.started(running("b"));
    const seen: string[] = [];
    store.find("b")!.onOutput((data) => seen.push(data));
    store.output("b", { offset: 0, data: "hel" });
    store.output("b", { offset: 3, data: "lo" });
    expect(seen).toEqual(["hel", "lo"]);
    expect(store.find("b")!.receivedData).toBe("hello");
  });

  it("marks a block cut when its output starts past what it has", () => {
    const { store } = storeWithRenderer();
    store.started(running("b"));
    store.output("b", { offset: 5000, data: "tail" });
    expect(store.find("b")!.cut).toBe(true);
    expect(store.find("b")!.receivedData).toBe("tail");
  });

  it("renders a block once it exits and lets go of its raw output", async () => {
    const { store, renderer } = storeWithRenderer();
    store.started(running("b"));
    store.output("b", { offset: 0, data: "hi\r\n" });
    store.exited(exited("b"));
    await settled();
    const block = store.find("b")!;
    expect(renderer.rendered).toEqual(["hi\r\n"]);
    expect(block.rendered?.text).toBe("hi\r\n");
    expect(block.receivedData).toBe("");
  });

  it("ignores output for a block it does not know", () => {
    const { store } = storeWithRenderer();
    store.output("nobody", { offset: 0, data: "x" });
    expect(store.blocks).toEqual([]);
  });

  it("drops a removed block", () => {
    const { store } = storeWithRenderer();
    store.started(running("a"));
    store.removed("a");
    expect(store.blocks).toEqual([]);
  });

  describe("replay", () => {
    it("renders finished blocks only once the replay is over, newest first", async () => {
      const { store, renderer } = storeWithRenderer();
      store.attached([exited("old", 1), exited("new", 2), running("live", 3)]);
      store.output("old", { offset: 0, data: "old output" });
      store.output("new", { offset: 0, data: "new output" });
      store.output("live", { offset: 0, data: "live output" });
      await settled();
      expect(renderer.rendered).toEqual([]);

      store.replayed();
      await settled();
      expect(renderer.rendered).toEqual(["new output", "old output"]);
      expect(store.find("live")!.rendered).toBeUndefined();
      expect(store.find("live")!.receivedData).toBe("live output");
    });

    it("keeps what it has and takes only the missing output when attached again", async () => {
      const { store, renderer } = storeWithRenderer();
      store.attached([running("b")]);
      store.output("b", { offset: 0, data: "first " });
      store.replayed();
      const block = store.find("b")!;

      store.attached([exited("b")]);
      store.output("b", { offset: 0, data: "first " });
      store.output("b", { offset: 6, data: "second" });
      store.replayed();
      await settled();

      expect(store.find("b")).toBe(block);
      expect(renderer.rendered).toEqual(["first second"]);
    });

    it("keeps a rendered block as it is when its output is replayed again", async () => {
      const { store, renderer } = storeWithRenderer();
      store.attached([exited("b")]);
      store.output("b", { offset: 0, data: "done" });
      store.replayed();
      await settled();

      store.attached([exited("b")]);
      store.output("b", { offset: 0, data: "done" });
      store.replayed();
      await settled();

      expect(renderer.rendered).toEqual(["done"]);
      expect(store.find("b")!.rendered?.text).toBe("done");
    });

    it("drops the blocks the server no longer has", () => {
      const { store } = storeWithRenderer();
      store.attached([exited("a"), exited("b")]);
      store.attached([exited("b")]);
      expect(store.blocks.map((block) => block.id)).toEqual(["b"]);
    });

    it("shows a replayed block as cut when the server kept only its end", async () => {
      const { store } = storeWithRenderer();
      store.attached([exited("b")]);
      store.output("b", { offset: 2048, data: "end" });
      store.replayed();
      await settled();
      expect(store.find("b")!.outputIsCut).toBe(true);
    });
  });
});

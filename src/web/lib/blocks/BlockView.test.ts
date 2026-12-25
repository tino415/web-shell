import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { maxLineLength } from "../../../shared/line-limit";
import type { BlockSummary } from "../../../shared/protocol";
import type { PagerKey } from "../keys/key-sequences";
import { ClientBlock } from "./block-store.svelte";
import BlockView from "./BlockView.svelte";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function lessBlock(): ClientBlock {
  const summary: BlockSummary = {
    id: "b",
    sessionId: "s",
    line: "git log",
    cwd: "/",
    startedAt: 1,
    size: { cols: 20, rows: 5 },
    state: { status: "running" },
  };
  const block = new ClientBlock(summary);
  block.receive({ offset: 0, data: "commit 1\r\n:" });
  return block;
}

function renderBlock(
  block: ClientBlock,
  { fullScreen = false, focused = false, saved = false } = {},
) {
  const pagerKey = vi.fn<(key: PagerKey) => void>();
  const toggleSaved = vi.fn();
  const handlers = {
    interrupt: () => {},
    runAgain: () => {},
    putBack: () => {},
    copy: () => {},
    remove: () => {},
    toggleFullScreen: () => {},
    typed: () => {},
    focus: () => {},
    alternateScreen: () => {},
    fitted: () => {},
    terminalReady: () => {},
    pagerKey,
    toggleSaved,
    pickWord: () => {},
  };
  render(BlockView, {
    props: {
      block,
      look: { theme: {}, fontFamily: "monospace", fontSize: 12 },
      home: undefined,
      now: 2,
      focused,
      fullScreen,
      saved,
      handlers,
    },
  });
  return { pagerKey, toggleSaved };
}

const pagerKeys = () => screen.queryByRole("toolbar", { name: "Pager keys" });

describe("BlockView pager keys", () => {
  it("shows once a running block has been quiet for a moment, and sends the key tapped", async () => {
    const { pagerKey } = renderBlock(lessBlock());
    expect(pagerKeys()).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(pagerKeys()).not.toBeNull();
    for (const name of ["q", "Space", "Up", "Down", "Enter"]) {
      await fireEvent.click(screen.getByRole("button", { name }));
    }
    expect(pagerKey.mock.calls.map(([key]) => key)).toEqual([
      "q",
      "Space",
      "ArrowUp",
      "ArrowDown",
      "Enter",
    ]);
  });

  it("goes away when new output arrives", async () => {
    const block = lessBlock();
    renderBlock(block);
    await vi.advanceTimersByTimeAsync(1000);
    expect(pagerKeys()).not.toBeNull();
    block.receive({ offset: 11, data: "\rcommit 2" });
    await vi.advanceTimersByTimeAsync(0);
    expect(pagerKeys()).toBeNull();
  });

  it("is not shown in full screen", async () => {
    renderBlock(lessBlock(), { fullScreen: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(pagerKeys()).toBeNull();
  });

  it("is not shown while the block has the keyboard and its key bar", async () => {
    renderBlock(lessBlock(), { focused: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(pagerKeys()).toBeNull();
  });
});

function finishedBlock(line = "make test"): ClientBlock {
  return new ClientBlock({
    id: "done",
    sessionId: "s",
    line,
    cwd: "/",
    startedAt: 1,
    size: { cols: 20, rows: 5 },
    state: { status: "exited", exitCode: 0, signal: null, endedAt: 2 },
  });
}

async function openActions() {
  await fireEvent.click(screen.getByRole("button", { name: "Block actions" }));
  return screen.getByRole("menu");
}

describe("BlockView saving the command", () => {
  it("offers to save the command of a finished block", async () => {
    const { toggleSaved } = renderBlock(finishedBlock());
    await openActions();
    await fireEvent.click(screen.getByRole("menuitem", { name: "Save command" }));
    expect(toggleSaved).toHaveBeenCalledOnce();
  });

  it("offers to remove a saved command instead", async () => {
    renderBlock(finishedBlock(), { saved: true });
    await openActions();
    expect(screen.queryByRole("menuitem", { name: "Save command" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Remove from saved" })).toBeTruthy();
  });

  it("does not offer it for a line longer than the server keeps", async () => {
    renderBlock(finishedBlock("x".repeat(maxLineLength + 1)));
    await openActions();
    expect(screen.queryByRole("menuitem", { name: "Save command" })).toBeNull();
  });

  it("does not offer it while the block runs", async () => {
    renderBlock(lessBlock());
    await openActions();
    expect(screen.queryByRole("menuitem", { name: "Save command" })).toBeNull();
  });
});

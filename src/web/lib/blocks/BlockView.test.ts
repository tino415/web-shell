import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { maxLineLength } from "../../../shared/line-limit";
import type { BlockSummary } from "../../../shared/protocol";
import type { PagerKey } from "../keys/key-sequences";
import { plainOutput } from "../output/rendered-output";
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
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  Range.prototype.getBoundingClientRect ??= () => document.body.getBoundingClientRect();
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
  { fullScreen = false, focused = false, saved = false, columns = 80 } = {},
) {
  const pagerKey = vi.fn<(key: PagerKey) => void>();
  const toggleSaved = vi.fn();
  const bringIntoView = vi.fn<(boxOf: () => DOMRect | undefined) => void>();
  const handlers = {
    interrupt: () => {},
    runAgain: () => {},
    putBack: () => {},
    copy: () => {},
    remove: () => {},
    toggleFullScreen: () => {},
    typed: () => {},
    composed: () => false,
    focus: () => {},
    alternateScreen: () => {},
    fitted: () => {},
    terminalReady: () => {},
    pagerKey,
    toggleSaved,
    pickWord: () => {},
    bringIntoView,
  };
  const { rerender } = render(BlockView, {
    props: {
      block,
      look: { theme: {}, fontFamily: "monospace", fontSize: 12 },
      home: undefined,
      now: 2,
      columns,
      focused,
      fullScreen,
      saved,
      handlers,
    },
  });
  return { pagerKey, toggleSaved, bringIntoView, rerender };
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

function finishedWith(text: string, ranAtColumns: number): ClientBlock {
  const block = finishedBlock();
  block.finish(plainOutput(text, ranAtColumns));
  return block;
}

const sixteen = "1234567890123456";
const unwrap = () => screen.queryByRole("button", { name: "Unwrap long lines" });
const wrap = () => screen.queryByRole("button", { name: "Wrap long lines" });
const drawnOutput = () => screen.getByRole("region", { name: "Output" }).querySelector(".output")!;

describe("BlockView long lines", () => {
  it("offers to unwrap a line longer than the columns of the screen", () => {
    renderBlock(finishedWith(`short\n${sixteen}`, 80), { columns: 15 });
    expect(unwrap()).not.toBeNull();
    expect(unwrap()!.getAttribute("aria-pressed")).toBe("false");
  });

  it("offers nothing when every line fits", () => {
    renderBlock(finishedWith(`short\n${sixteen}`, 80), { columns: 16 });
    expect(unwrap()).toBeNull();
    expect(wrap()).toBeNull();
  });

  it("offers nothing for a line that fits the screen, though its command ran narrower", () => {
    renderBlock(finishedWith(sixteen, 15), { columns: 80 });
    expect(unwrap()).toBeNull();
  });

  it("offers nothing on a running block", () => {
    renderBlock(lessBlock(), { columns: 5 });
    expect(unwrap()).toBeNull();
  });

  it("unwraps the output and wraps it again", async () => {
    renderBlock(finishedWith(sixteen, 80), { columns: 15 });
    expect(drawnOutput().classList.contains("unwrapped")).toBe(false);

    await fireEvent.click(unwrap()!);
    expect(drawnOutput().classList.contains("unwrapped")).toBe(true);
    expect(wrap()!.getAttribute("aria-pressed")).toBe("true");
    expect(unwrap()).toBeNull();

    await fireEvent.click(wrap()!);
    expect(drawnOutput().classList.contains("unwrapped")).toBe(false);
    expect(unwrap()).not.toBeNull();
  });

  it("gives the focus to the block's menu button when the screen gets wide enough", async () => {
    const { rerender } = renderBlock(finishedWith(sixteen, 80), { columns: 15 });
    unwrap()!.focus();
    await rerender({ columns: 80 });
    expect(unwrap()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Block actions" }));
  });

  it("keeps the focus where it is when a button without it goes", async () => {
    const { rerender } = renderBlock(finishedWith(sixteen, 80), { columns: 15 });
    await rerender({ columns: 80 });
    expect(unwrap()).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps the way back to wrapped lines when the screen gets wider", async () => {
    const { rerender } = renderBlock(finishedWith(sixteen, 80), { columns: 15 });
    await fireEvent.click(unwrap()!);
    await rerender({ columns: 80 });
    expect(wrap()).not.toBeNull();

    wrap()!.focus();
    await fireEvent.click(wrap()!);
    expect(wrap()).toBeNull();
    expect(unwrap()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Block actions" }));
  });
});

const threeHundredLines = Array.from({ length: 300 }, (_, at) => `line-${at + 1}`).join("\n");
const findItem = () => screen.queryByRole("menuitem", { name: "Find in the output" });
const findSheet = () => screen.queryByRole("dialog", { name: "Find in the output" });
const textToFind = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Text to find" });
const blockActions = () => screen.getByRole("button", { name: "Block actions" });

async function openFind() {
  const menu = await openActions();
  await fireEvent.click(within(menu).getByRole("menuitem", { name: "Find in the output" }));
}

describe("BlockView find in the output", () => {
  it("is offered for a finished block that printed something", async () => {
    renderBlock(finishedWith("one\ntwo", 80));
    await openActions();
    expect(findItem()).not.toBeNull();
  });

  it("is not offered for a finished block that printed nothing", async () => {
    const silent = finishedBlock();
    silent.finish({ lines: [], text: "", cols: 80, linesDropped: false });
    renderBlock(silent);
    await openActions();
    expect(findItem()).toBeNull();
  });

  it("is not offered while the block runs", async () => {
    renderBlock(lessBlock());
    await openActions();
    expect(findItem()).toBeNull();
  });

  it("unfolds the output for a picked line, focuses it and asks for it in view", async () => {
    const { bringIntoView } = renderBlock(finishedWith(threeHundredLines, 80));
    expect(screen.queryByText("line-150")).toBeNull();

    await openFind();
    await fireEvent.input(textToFind(), { target: { value: "LINE-150" } });
    await fireEvent.click(screen.getByRole("button", { name: "line-150" }));

    await vi.waitFor(() => expect(bringIntoView).toHaveBeenCalledOnce());
    expect(findSheet()).toBeNull();
    expect(screen.getByRole("button", { name: "Show only the last lines" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("line-150");
  });

  it("asks for no scroll when another line was picked meanwhile", async () => {
    const { bringIntoView } = renderBlock(finishedWith(threeHundredLines, 80));
    await openFind();
    await fireEvent.input(textToFind(), { target: { value: "line-2" } });
    const overtaken = fireEvent.click(screen.getByRole("button", { name: "line-290" }));
    await fireEvent.click(screen.getByRole("button", { name: "line-299" }));
    await overtaken;

    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe("line-299"));
    expect(bringIntoView).toHaveBeenCalledOnce();
  });

  it("drops the found line when the output is folded again", async () => {
    renderBlock(finishedWith(threeHundredLines, 80));
    await openFind();
    await fireEvent.input(textToFind(), { target: { value: "line-150" } });
    await fireEvent.click(screen.getByRole("button", { name: "line-150" }));
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe("line-150"));

    await fireEvent.click(screen.getByRole("button", { name: "Show only the last lines" }));
    await fireEvent.click(screen.getByRole("button", { name: /^Show all 300 lines/ }));

    expect(screen.getByText("line-150").closest(".line")?.hasAttribute("tabindex")).toBe(false);
  });

  it("gives the focus back to the menu button when closed, and keeps the text", async () => {
    renderBlock(finishedWith(threeHundredLines, 80));
    await openFind();
    await fireEvent.input(textToFind(), { target: { value: "line-15" } });

    await fireEvent.click(screen.getByRole("button", { name: "Close find" }));

    await vi.waitFor(() => expect(document.activeElement).toBe(blockActions()));
    expect(findSheet()).toBeNull();
    await openFind();
    expect(textToFind().value).toBe("line-15");
  });
});

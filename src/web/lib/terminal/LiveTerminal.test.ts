import { cleanup, render, waitFor } from "@testing-library/svelte";
import { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BlockSummary, TerminalSize } from "../../../shared/protocol";
import { ClientBlock } from "../blocks/block-store.svelte";
import LiveTerminal from "./LiveTerminal.svelte";

let composedIn: Terminal | undefined;

afterEach(() => {
  if (composedIn) endWord(composedIn);
  composedIn = undefined;
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const askCursorPosition = "\x1b[6n";

function runningBlock(): ClientBlock {
  const summary: BlockSummary = {
    id: "b",
    sessionId: "s",
    line: "vim",
    cwd: "/",
    startedAt: 1,
    size: { cols: 20, rows: 5 },
    state: { status: "running" },
  };
  return new ClientBlock(summary);
}

function mount(block: ClientBlock, { fullScreen = false, takesLetters = false } = {}) {
  const onTyped = vi.fn<(data: string, held: string) => void>();
  const onComposed = vi.fn<(unsent: string, held: string) => boolean>(() => takesLetters);
  const onFocus = vi.fn();
  const onFitted = vi.fn<(size: TerminalSize) => void>();
  let terminal: Terminal | undefined;
  const { rerender } = render(LiveTerminal, {
    props: {
      block,
      look: { theme: {}, fontFamily: "monospace", fontSize: 12 },
      fullScreen,
      focused: false,
      onTyped,
      onComposed,
      onFocus,
      onAlternateScreen: () => {},
      onFitted,
      onReady: (created: Terminal | undefined) => (terminal = created ?? terminal),
    },
  });
  return { onTyped, onComposed, onFocus, onFitted, terminal: () => terminal!, rerender };
}

const largerLook = { theme: {}, fontFamily: "monospace", fontSize: 16 };
const focusReportsOn = "\x1b[?1004h";

function composeIn(terminal: Terminal, ...texts: string[]) {
  const textarea = terminal.textarea!;
  const before = textarea.value;
  composedIn = terminal;
  textarea.addEventListener("blur", () => endWord(terminal), { once: true });
  textarea.dispatchEvent(new CompositionEvent("compositionstart"));
  for (const text of texts) {
    textarea.value = before + text;
    textarea.dispatchEvent(new InputEvent("input", { isComposing: true, data: text }));
  }
}

function endWord(terminal: Terminal) {
  terminal.textarea!.dispatchEvent(new CompositionEvent("compositionend"));
}

function pressComposingKey(terminal: Terminal) {
  terminal.textarea!.dispatchEvent(new KeyboardEvent("keydown", { keyCode: 229 }));
}

const xtermToSend = () => new Promise<void>((resolve) => setTimeout(resolve));
const written = (terminal: Terminal) => new Promise<void>((resolve) => terminal.write("", resolve));

describe("LiveTerminal", () => {
  it("offers each letter a keyboard still composes, with the ones it held before", () => {
    const { onComposed, terminal } = mount(runningBlock());
    terminal().textarea!.value = "sent ";
    composeIn(terminal(), "a", "ab");
    expect(onComposed.mock.calls).toEqual([
      ["a", ""],
      ["ab", "a"],
    ]);
  });

  it("drops the composition whose letter was taken, and tells the program nothing", async () => {
    const block = runningBlock();
    const { onTyped, onFocus, terminal } = mount(block, { takesLetters: true });
    terminal().focus();
    await written(terminal());
    block.receive({ offset: 0, data: focusReportsOn });
    await written(terminal());
    onTyped.mockClear();
    onFocus.mockClear();
    composeIn(terminal(), "x");
    expect(terminal().textarea!.value).toBe("");
    expect(document.activeElement).toBe(terminal().textarea);
    expect(onTyped).not.toHaveBeenCalled();
    expect(onFocus).not.toHaveBeenCalled();
  });

  it("types no Delete when a taken letter began a word after text already sent", async () => {
    const { onTyped, terminal } = mount(runningBlock(), { takesLetters: true });
    terminal().focus();
    terminal().textarea!.value = "sent ";
    pressComposingKey(terminal());
    composeIn(terminal(), "x");
    await xtermToSend();
    expect(onTyped).not.toHaveBeenCalled();
    expect(terminal().textarea!.value).toBe("sent ");
  });

  it("tells which letters of a finished word the keyboard held", async () => {
    const { onTyped, terminal } = mount(runningBlock());
    composeIn(terminal(), "a", "ab");
    endWord(terminal());
    await xtermToSend();
    terminal().input("x");
    expect(onTyped.mock.calls).toEqual([
      ["ab", "ab"],
      ["x", ""],
    ]);
  });

  it("offers a finished word again with the next letter while it is not sent yet", async () => {
    const { onTyped, onComposed, terminal } = mount(runningBlock());
    onComposed.mockImplementation((unsent) => unsent === "abx");
    terminal().focus();
    composeIn(terminal(), "ab");
    endWord(terminal());
    composeIn(terminal(), "x");
    await xtermToSend();
    expect(onComposed).toHaveBeenLastCalledWith("abx", "ab");
    expect(onTyped).not.toHaveBeenCalled();
  });

  it("does not type the answers to queries in the replayed output", async () => {
    const block = runningBlock();
    block.receive({ offset: 0, data: `old screen${askCursorPosition}` });
    const { onTyped, terminal } = mount(block);
    await written(terminal());
    expect(onTyped).not.toHaveBeenCalled();
  });

  it("answers a query that arrives after the replay", async () => {
    const block = runningBlock();
    block.receive({ offset: 0, data: "old screen" });
    const { onTyped, terminal } = mount(block);
    await written(terminal());
    block.receive({ offset: 10, data: askCursorPosition });
    await written(terminal());
    await waitFor(() => expect(onTyped).toHaveBeenCalledWith("\x1b[1;11R", ""));
  });

  it("draws at the new text size when the look changes", async () => {
    const { terminal, rerender } = mount(runningBlock());
    expect(terminal().options.fontSize).toBe(12);
    await rerender({ look: largerLook });
    expect(terminal().options.fontSize).toBe(16);
  });

  it("fits a full-screen program again when the text size changes", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const { onFitted, terminal, rerender } = mount(runningBlock(), { fullScreen: true });
    vi.spyOn(FitAddon.prototype, "proposeDimensions").mockImplementation(() =>
      terminal().options.fontSize === 16 ? { cols: 100, rows: 40 } : { cols: 133, rows: 53 },
    );
    await tick();
    onFitted.mockClear();

    await rerender({ look: largerLook });
    expect(onFitted.mock.calls).toEqual([[{ cols: 100, rows: 40 }]]);
  });

  it("fits nothing when the text size changes outside full screen", async () => {
    vi.spyOn(FitAddon.prototype, "proposeDimensions").mockReturnValue({ cols: 100, rows: 40 });
    const { onFitted, rerender } = mount(runningBlock());
    await rerender({ look: largerLook });
    expect(onFitted).not.toHaveBeenCalled();
  });
});

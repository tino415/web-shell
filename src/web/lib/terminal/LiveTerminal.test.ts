import { cleanup, render, waitFor } from "@testing-library/svelte";
import { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BlockSummary, TerminalSize } from "../../../shared/protocol";
import { ClientBlock } from "../blocks/block-store.svelte";
import LiveTerminal from "./LiveTerminal.svelte";

afterEach(() => {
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

function mount(block: ClientBlock, { fullScreen = false } = {}) {
  const onTyped = vi.fn<(data: string) => void>();
  const onFitted = vi.fn<(size: TerminalSize) => void>();
  let terminal: Terminal | undefined;
  const { rerender } = render(LiveTerminal, {
    props: {
      block,
      look: { theme: {}, fontFamily: "monospace", fontSize: 12 },
      fullScreen,
      focused: false,
      onTyped,
      onFocus: () => {},
      onAlternateScreen: () => {},
      onFitted,
      onReady: (created: Terminal | undefined) => (terminal = created ?? terminal),
    },
  });
  return { onTyped, onFitted, terminal: () => terminal!, rerender };
}

const largerLook = { theme: {}, fontFamily: "monospace", fontSize: 16 };
const written = (terminal: Terminal) => new Promise<void>((resolve) => terminal.write("", resolve));

describe("LiveTerminal", () => {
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
    await waitFor(() => expect(onTyped).toHaveBeenCalledWith("\x1b[1;11R"));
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

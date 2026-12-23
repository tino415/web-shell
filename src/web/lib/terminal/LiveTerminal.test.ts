import { cleanup, render, waitFor } from "@testing-library/svelte";
import type { Terminal } from "@xterm/xterm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BlockSummary } from "../../../shared/protocol";
import { ClientBlock } from "../blocks/block-store.svelte";
import LiveTerminal from "./LiveTerminal.svelte";

afterEach(cleanup);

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

function mount(block: ClientBlock) {
  const onTyped = vi.fn<(data: string) => void>();
  let terminal: Terminal | undefined;
  render(LiveTerminal, {
    props: {
      block,
      look: { theme: {}, fontFamily: "monospace", fontSize: 12 },
      fullScreen: false,
      focused: false,
      onTyped,
      onFocus: () => {},
      onAlternateScreen: () => {},
      onFitted: () => {},
      onReady: (created: Terminal | undefined) => (terminal = created ?? terminal),
    },
  });
  return { onTyped, terminal: () => terminal! };
}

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
});

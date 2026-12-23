import { Terminal } from "@xterm/xterm";
import type { TerminalSize } from "../../../shared/protocol";
import { renderBuffer, type RenderedOutput } from "./rendered-output";

export interface OutputRenderer {
  render(data: string, size: TerminalSize): Promise<RenderedOutput>;
}

export const renderedScrollback = 10_000;

export function offscreenRenderer(): OutputRenderer {
  let terminal: Terminal | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  async function renderNow(data: string, size: TerminalSize): Promise<RenderedOutput> {
    terminal ??= new Terminal({
      cols: size.cols,
      rows: size.rows,
      scrollback: renderedScrollback,
      allowProposedApi: true,
    });
    terminal.reset();
    terminal.resize(size.cols, size.rows);
    await new Promise<void>((resolve) => terminal!.write(data, resolve));
    const buffer = terminal.buffer.normal;
    return renderBuffer(buffer, size.cols, buffer.length >= size.rows + renderedScrollback);
  }

  return {
    render(data, size) {
      const rendered = queue.then(() => renderNow(data, size));
      queue = rendered.catch(() => undefined);
      return rendered;
    },
  };
}

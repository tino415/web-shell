import type { BlockSignal, TerminalSize } from "../../shared/protocol";
import type { BlockExit, BlockProcess } from "./target";

export class PendingBlock implements BlockProcess {
  readonly #outputListeners: ((data: string) => void)[] = [];
  readonly #exitListeners: ((exit: BlockExit) => void)[] = [];
  #size: TerminalSize;
  #input = "";
  #started: BlockProcess | null = null;
  #exit: BlockExit | null = null;

  constructor(
    ready: Promise<unknown>,
    start: (size: TerminalSize) => BlockProcess,
    size: TerminalSize,
  ) {
    this.#size = size;
    ready
      .then(() => {
        if (!this.#exit) this.#attach(start(this.#size));
      })
      .catch((error: unknown) => this.#fail(error));
  }

  onOutput(listener: (data: string) => void): void {
    if (this.#started) this.#started.onOutput(listener);
    else this.#outputListeners.push(listener);
  }

  onExit(listener: (exit: BlockExit) => void): void {
    if (this.#exit) listener(this.#exit);
    else if (this.#started) this.#started.onExit(listener);
    else this.#exitListeners.push(listener);
  }

  write(data: string): void {
    if (this.#started) this.#started.write(data);
    else if (!this.#exit) this.#input += data;
  }

  resize(size: TerminalSize): void {
    if (this.#started) this.#started.resize(size);
    else this.#size = size;
  }

  signal(signal: BlockSignal): void {
    if (this.#started) this.#started.signal(signal);
    else this.#finish({ exitCode: null, signal: `SIG${signal}` });
  }

  #attach(block: BlockProcess): void {
    this.#started = block;
    for (const listener of this.#outputListeners.splice(0)) block.onOutput(listener);
    for (const listener of this.#exitListeners.splice(0)) block.onExit(listener);
    if (this.#input) block.write(this.#input);
    this.#input = "";
  }

  #fail(error: unknown): void {
    if (this.#exit) return;
    const message = error instanceof Error ? error.message : String(error);
    for (const listener of this.#outputListeners) listener(`web-shell: ${message}\r\n`);
    this.#finish({ exitCode: 1, signal: null });
  }

  #finish(exit: BlockExit): void {
    if (this.#exit) return;
    this.#exit = exit;
    for (const listener of this.#exitListeners.splice(0)) listener(exit);
  }
}

import { constants, homedir } from "node:os";
import { spawn as spawnPty, type IPty } from "node-pty";
import type { BlockSignal, TerminalSize } from "../../shared/protocol";
import type { BlockExit, BlockProcess } from "./target";

export interface EndedBlock {
  exit: BlockExit;
  lastWords?: string;
}

export interface TerminalControl {
  deliverSignal(signal: BlockSignal): void;
  settleExit?(exit: BlockExit): Promise<EndedBlock>;
}

export function openTerminal(argv: string[], size: TerminalSize, env: NodeJS.ProcessEnv): IPty {
  const [file, ...args] = argv;
  if (file === undefined) throw new Error("a block needs a program to run");
  return spawnPty(file, args, {
    name: "xterm-256color",
    cols: size.cols,
    rows: size.rows,
    cwd: homedir(),
    env: definedValues(env),
  });
}

export class TerminalBlock implements BlockProcess {
  readonly #terminal: IPty;
  readonly #control: TerminalControl;
  readonly #outputListeners: ((data: string) => void)[] = [];
  readonly #exitListeners: ((exit: BlockExit) => void)[] = [];
  #outputBeforeListening = "";
  #ending = false;
  #exit: BlockExit | null = null;

  constructor(terminal: IPty, control: TerminalControl) {
    this.#terminal = terminal;
    this.#control = control;
    terminal.onData((data) => this.#emitOutput(data));
    terminal.onExit(({ exitCode, signal }) => void this.#end(blockExit(exitCode, signal)));
  }

  onOutput(listener: (data: string) => void): void {
    this.#outputListeners.push(listener);
    if (this.#outputBeforeListening) {
      const pending = this.#outputBeforeListening;
      this.#outputBeforeListening = "";
      listener(pending);
    }
  }

  onExit(listener: (exit: BlockExit) => void): void {
    if (this.#exit) listener(this.#exit);
    else this.#exitListeners.push(listener);
  }

  write(data: string): void {
    if (!this.#ending) this.#terminal.write(data);
  }

  resize(size: TerminalSize): void {
    if (!this.#ending) this.#terminal.resize(size.cols, size.rows);
  }

  signal(signal: BlockSignal): void {
    if (!this.#ending) this.#control.deliverSignal(signal);
  }

  async #end(exit: BlockExit): Promise<void> {
    this.#ending = true;
    const ended: EndedBlock = this.#control.settleExit
      ? await this.#control.settleExit(exit).catch(() => ({ exit }))
      : { exit };
    if (ended.lastWords) this.#emitOutput(ended.lastWords);
    this.#exit = ended.exit;
    for (const listener of this.#exitListeners.splice(0)) listener(ended.exit);
  }

  #emitOutput(data: string): void {
    if (this.#outputListeners.length === 0) this.#outputBeforeListening += data;
    for (const listener of this.#outputListeners) listener(data);
  }
}

function blockExit(exitCode: number, signal: number | undefined): BlockExit {
  if (!signal) return { exitCode, signal: null };
  return { exitCode: null, signal: signalName(signal) };
}

function signalName(signal: number): string {
  const entry = Object.entries(constants.signals).find(([, number]) => number === signal);
  return entry ? entry[0] : String(signal);
}

function definedValues(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

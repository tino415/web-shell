import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { constants, homedir, hostname } from "node:os";
import { spawn as spawnPty, type IPty } from "node-pty";
import type { BlockSignal, TerminalSize } from "../../shared/protocol";
import type { AgentClientOptions, AgentProcess } from "../agent/agentClient";
import { agentScriptPath, agentShellArguments } from "../agent/agentScript";
import { agentProcessFrom } from "../agent/childProcessAgent";
import { AgentTarget } from "./agentTarget";
import type { BlockExit, BlockProcess } from "./target";

export interface LocalTargetOptions {
  id?: string;
  label?: string;
  env?: NodeJS.ProcessEnv;
  agent?: AgentClientOptions;
}

export function createLocalTarget(options: LocalTargetOptions = {}): AgentTarget {
  const env = options.env ?? process.env;
  return new AgentTarget(
    { id: options.id ?? "local", kind: "local", label: options.label ?? hostname() },
    {
      startAgent: () => startLocalAgent(env),
      spawnUnderTerminal: (argv, size) => spawnLocalBlock(argv, size, env),
    },
    options.agent,
  );
}

export function startLocalAgent(env: NodeJS.ProcessEnv): AgentProcess {
  return agentProcessFrom(
    spawn("bash", [...agentShellArguments, agentScriptPath()], {
      stdio: "pipe",
      detached: true,
      env,
    }),
  );
}

export function spawnLocalBlock(
  argv: string[],
  size: TerminalSize,
  env: NodeJS.ProcessEnv,
): BlockProcess {
  const [file, ...args] = argv;
  if (file === undefined) throw new Error("a block needs a program to run");
  const terminal = spawnPty(file, args, {
    name: "xterm-256color",
    cols: size.cols,
    rows: size.rows,
    cwd: homedir(),
    env: definedValues(env),
  });
  return new TerminalBlock(terminal);
}

class TerminalBlock implements BlockProcess {
  readonly #terminal: IPty;
  readonly #outputListeners: ((data: string) => void)[] = [];
  readonly #exitListeners: ((exit: BlockExit) => void)[] = [];
  #outputBeforeListening = "";
  #exit: BlockExit | null = null;

  constructor(terminal: IPty) {
    this.#terminal = terminal;
    terminal.onData((data) => this.#emitOutput(data));
    terminal.onExit(({ exitCode, signal }) => this.#emitExit(blockExit(exitCode, signal)));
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
    if (!this.#exit) this.#terminal.write(data);
  }

  resize(size: TerminalSize): void {
    if (!this.#exit) this.#terminal.resize(size.cols, size.rows);
  }

  signal(signal: BlockSignal): void {
    if (this.#exit) return;
    signalForegroundJob(this.#terminal.pid, `SIG${signal}` as NodeJS.Signals);
  }

  #emitOutput(data: string): void {
    if (this.#outputListeners.length === 0) this.#outputBeforeListening += data;
    for (const listener of this.#outputListeners) listener(data);
  }

  #emitExit(exit: BlockExit): void {
    this.#exit = exit;
    for (const listener of this.#exitListeners.splice(0)) listener(exit);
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

function signalForegroundJob(terminalLeader: number, signal: NodeJS.Signals): void {
  const group = foregroundProcessGroup(terminalLeader) ?? terminalLeader;
  for (const target of [-group, -terminalLeader]) {
    try {
      process.kill(target, signal);
      return;
    } catch {
      continue;
    }
  }
}

function foregroundProcessGroup(pid: number): number | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fieldsAfterName = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    const terminalProcessGroup = Number(fieldsAfterName[5]);
    return terminalProcessGroup > 0 ? terminalProcessGroup : null;
  } catch {
    return null;
  }
}

function definedValues(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

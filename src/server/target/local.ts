import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import type { TerminalSize } from "../../shared/protocol";
import type { AgentClientOptions, AgentProcess } from "../agent/agentClient";
import { agentScriptPath, agentShellArguments } from "../agent/agentScript";
import { agentProcessFrom } from "../agent/childProcessAgent";
import { AgentTarget } from "./agentTarget";
import type { BlockProcess } from "./target";
import { TerminalBlock, openTerminal } from "./terminalBlock";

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
  const terminal = openTerminal(argv, size, env);
  return new TerminalBlock(terminal, {
    deliverSignal: (signal) => {
      if (signal === "INT") interruptWholeLine(terminal.pid);
      else signalForegroundJob(terminal.pid, `SIG${signal}`);
    },
  });
}

function interruptWholeLine(launcher: number): void {
  signalLauncher(launcher, "SIGSTOP");
  signalForegroundJob(launcher, "SIGINT");
  signalLauncher(launcher, "SIGURG");
  signalLauncher(launcher, "SIGCONT");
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

function signalLauncher(launcher: number, signal: NodeJS.Signals): void {
  try {
    process.kill(launcher, signal);
  } catch {
    return;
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

import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { AgentProcess } from "./agentClient";

const killGraceMs = 1_000;

export function agentProcessFrom(child: ChildProcessWithoutNullStreams): AgentProcess {
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.once("error", () => resolve());
  });
  return {
    input: child.stdin,
    output: child.stdout,
    diagnostics: child.stderr,
    pid: child.pid,
    exited,
    terminate: () => terminateProcessGroup(child.pid, exited),
  };
}

function terminateProcessGroup(pid: number | undefined, exited: Promise<void>): void {
  if (pid === undefined) return;
  signalGroup(pid, "SIGTERM");
  signalGroup(pid, "SIGCONT");
  const killer = setTimeout(() => signalGroup(pid, "SIGKILL"), killGraceMs);
  void exited.then(() => clearTimeout(killer));
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      return;
    }
  }
}

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { describe } from "vitest";
import type { BlockSignal, TerminalSize } from "../../shared/protocol";
import type { AgentTarget } from "./agentTarget";
import type { BlockExit, BlockProcess, Target } from "./target";

export interface FinishedBlock {
  output: string;
  exit: BlockExit;
}

export function runBlock(
  target: AgentTarget,
  sessionId: string,
  line: string,
  size: TerminalSize = { cols: 200, rows: 40 },
): Promise<FinishedBlock> {
  return finished(target.spawnBlock(sessionId, line, size));
}

export function finished(block: BlockProcess): Promise<FinishedBlock> {
  return new Promise((resolve) => {
    let output = "";
    block.onOutput((data) => (output += data));
    block.onExit((exit) => resolve({ output, exit }));
  });
}

export function outputSoFar(block: BlockProcess): () => string {
  let output = "";
  block.onOutput((data) => (output += data));
  return () => output;
}

export async function freshSession(target: AgentTarget): Promise<string> {
  const sessionId = randomUUID();
  await target.openSession(sessionId);
  return sessionId;
}

export function agentProcessesMentioning(text: string): string[] {
  return execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.includes(text) && !line.includes(" ps -eo "));
}

export function isRunning(pid: number): boolean {
  return execFileSync("ps", ["-eo", "pid="], { encoding: "utf8" })
    .split("\n")
    .some((line) => Number(line.trim()) === pid);
}

export function runsAsChildOf(parent: number, command: string): boolean {
  return execFileSync("ps", ["-eo", "ppid=,args="], { encoding: "utf8" })
    .split("\n")
    .some((row) => row.trim().startsWith(`${parent} `) && row.endsWith(command));
}

export async function waitUntil(condition: () => boolean, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("the condition did not come true in time");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export class TemporaryDirectories {
  readonly #made: string[] = [];

  make(prefix = "web-shell-test-"): string {
    const directory = mkdtempSync(join(tmpdir(), prefix));
    this.#made.push(directory);
    return directory;
  }

  removeAll(): void {
    for (const directory of this.#made.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

export interface SignalledProgram {
  caught: string;
  stillRunning: boolean;
  exit: BlockExit;
}

export async function signalAProgram(
  target: Target,
  sessionId: string,
  signal: BlockSignal,
  directory: string,
): Promise<SignalledProgram> {
  const caught = `${directory}/caught-${signal}`;
  const pid = `${directory}/pid-${signal}`;
  const program = [
    `echo $$ > ${pid}`,
    `for s in INT TERM HUP QUIT; do trap "echo $s >> ${caught}; exit 0" "$s"; done`,
    "echo ready",
    "while :; do sleep 0.05; done",
  ].join("; ");
  const block = target.spawnBlock(sessionId, `trap : INT TERM HUP QUIT; bash -c '${program}'`, {
    cols: 80,
    rows: 24,
  });
  const output = outputSoFar(block);
  const done = finished(block);
  await waitUntil(() => output().includes("ready"), 10_000);
  block.signal(signal);
  const { exit } = await done;
  const read = (argv: string[]) => target.capture({ argv, timeoutMs: 5_000, maxBytes: 1_000 });
  const programPid = (await read(["cat", pid])).stdout.trim();
  return {
    caught: (await read(["cat", caught])).stdout,
    stillRunning: (await read(["kill", "-0", programPid])).exitCode === 0,
    exit,
  };
}

export const testMachineConfig = "/test-ssh/config";

export function describeOnTestMachine(title: string, tests: () => void): void {
  if (existsSync(testMachineConfig)) describe(title, tests);
  else
    describe.skip(
      `${title}: skipped, ${testMachineConfig} is absent outside the compose stack`,
      tests,
    );
}

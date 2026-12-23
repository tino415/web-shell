import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { TerminalSize } from "../../shared/protocol";
import type { AgentTarget } from "./agentTarget";
import type { BlockExit, BlockProcess } from "./target";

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

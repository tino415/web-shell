import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Writable } from "node:stream";

export const agentShellArguments = ["--noprofile", "--norc"] as const;

export function agentScriptPath(): string {
  return fileURLToPath(new URL("./agent.bash", import.meta.url));
}

export function readAgentScript(): string {
  return readFileSync(agentScriptPath(), "utf8");
}

export function feedAgentScript(input: Writable): void {
  input.write(readAgentScript());
}

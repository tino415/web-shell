import type { SessionId, SessionSummary } from "../../../shared/protocol";
import { shortPath } from "../../../shared/short-path";
import type { ShellState } from "./shell-state.svelte";

const folderLength = 40;

export function sessionNames(shell: ShellState): ReadonlyMap<SessionId, string> {
  const names = new Map<SessionId, string>();
  const machinesNamed = new Set<string>();
  for (const session of oldestFirst(shell.sessions)) {
    const machine = shell.targetOf(session)?.label ?? session.targetId;
    const isTheFirstOnIt = !machinesNamed.has(machine);
    machinesNamed.add(machine);
    const name = isTheFirstOnIt
      ? `*shell* ${machine}`
      : `*shell* ${machine} ${folderOf(shell, session)}`;
    names.set(session.id, untaken(name, new Set(names.values())));
  }
  return names;
}

export function oldestFirst(sessions: readonly SessionSummary[]): SessionSummary[] {
  return [...sessions].sort((a, b) => a.createdAt - b.createdAt);
}

export function folderOf(shell: ShellState, session: SessionSummary): string {
  return shortPath(session.cwd, shell.targetOf(session)?.facts?.home, folderLength);
}

function untaken(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  let number = 2;
  while (taken.has(`${name}<${number}>`)) number += 1;
  return `${name}<${number}>`;
}

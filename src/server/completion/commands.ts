import { commandCandidate } from "../../shared/command-candidate";
import type { Candidate } from "../../shared/completion";
import { fileCandidates } from "./files";
import type { LayerRequest } from "./layer";
import type { UsageRanking } from "./ranking";

export async function commandCandidates(
  request: LayerRequest,
  ranking: UsageRanking | undefined,
): Promise<Candidate[]> {
  const { target, context, deadline } = request;
  const typed = context.word.unquoted;
  if (typed.includes("/")) return fileCandidates(request, { path: typed });
  const summary = target.summary();
  const timesRun = ranking
    ? await deadline.race(ranking.timesRun(summary.id), new Map<string, number>())
    : new Map<string, number>();
  return rankCommandNames(summary.facts?.commandNames ?? [], typed, timesRun).map((name) => ({
    ...commandCandidate(name),
    ...(isUsual(name, timesRun) ? { usual: true as const } : {}),
  }));
}

function isUsual(name: string, timesRun: ReadonlyMap<string, number>): boolean {
  return (timesRun.get(name) ?? 0) > 0 || everydayCommands.includes(name);
}

export function rankCommandNames(
  names: readonly string[],
  typed: string,
  timesRun: ReadonlyMap<string, number>,
): string[] {
  const byUse = (a: string, b: string) =>
    (timesRun.get(b) ?? 0) - (timesRun.get(a) ?? 0) ||
    everydayRank(a) - everydayRank(b) ||
    Number(madeOfSigns(a)) - Number(madeOfSigns(b)) ||
    alphabetical(a.toLowerCase(), b.toLowerCase()) ||
    alphabetical(a, b);
  const prefixed = names.filter((name) => name.startsWith(typed)).sort(byUse);
  const containing = names
    .filter((name) => !name.startsWith(typed) && name.includes(typed))
    .sort(byUse);
  return [...prefixed, ...containing];
}

const everydayCommands = [
  "cd",
  "ls",
  "cat",
  "less",
  "git",
  "grep",
  "find",
  "cp",
  "mv",
  "rm",
  "mkdir",
  "echo",
  "tail",
  "head",
  "touch",
  "vim",
  "nano",
  "man",
  "ps",
  "top",
  "kill",
  "df",
  "du",
  "tar",
  "ssh",
  "curl",
  "chmod",
  "diff",
  "sed",
  "wc",
  "sort",
  "systemctl",
  "journalctl",
];

function everydayRank(name: string): number {
  const index = everydayCommands.indexOf(name);
  return index < 0 ? everydayCommands.length : index;
}

function madeOfSigns(name: string): boolean {
  return !/^[\p{L}\p{N}]/u.test(name);
}

function alphabetical(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

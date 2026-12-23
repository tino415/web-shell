import type { Candidate } from "../../shared/completion";
import { quoteWord } from "../../shared/shell";
import { fileCandidates } from "./files";
import type { LayerRequest } from "./layer";

export interface CommandRanking {
  timesRun(targetId: string): Promise<ReadonlyMap<string, number>>;
}

export async function commandCandidates(
  request: LayerRequest,
  ranking: CommandRanking | undefined,
): Promise<Candidate[]> {
  const { target, context, deadline } = request;
  const typed = context.word.unquoted;
  if (typed.includes("/")) return fileCandidates(request, { path: typed });
  const summary = target.summary();
  const timesRun = ranking
    ? await deadline.race(ranking.timesRun(summary.id), new Map<string, number>())
    : new Map<string, number>();
  return rankCommandNames(summary.facts?.commandNames ?? [], typed, timesRun).map((name) => ({
    insertText: quoteWord(name),
    label: name,
    kind: "command",
    source: "commands",
    appendSpace: true,
  }));
}

export function rankCommandNames(
  names: readonly string[],
  typed: string,
  timesRun: ReadonlyMap<string, number>,
): string[] {
  const byUse = (a: string, b: string) =>
    (timesRun.get(b) ?? 0) - (timesRun.get(a) ?? 0) ||
    Number(madeOfSigns(a)) - Number(madeOfSigns(b)) ||
    alphabetical(a.toLowerCase(), b.toLowerCase()) ||
    alphabetical(a, b);
  const prefixed = names.filter((name) => name.startsWith(typed)).sort(byUse);
  const containing = names
    .filter((name) => !name.startsWith(typed) && name.includes(typed))
    .sort(byUse);
  return [...prefixed, ...containing];
}

function madeOfSigns(name: string): boolean {
  return !/^[\p{L}\p{N}]/u.test(name);
}

function alphabetical(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

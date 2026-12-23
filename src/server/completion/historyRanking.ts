import { parseLine, unquoteWord } from "../../shared/shell";
import type { History } from "../session/history";
import type { CommandRanking } from "./commands";

export interface HistoryRankingOptions {
  linesRead?: number;
  lifetimeMs?: number;
  now?: () => number;
}

export function historyRanking(
  history: Pick<History, "query">,
  options: HistoryRankingOptions = {},
): CommandRanking {
  const linesRead = options.linesRead ?? 5_000;
  const lifetimeMs = options.lifetimeMs ?? 30_000;
  const now = options.now ?? Date.now;
  let counted: { at: number; byTarget: Promise<Map<string, Map<string, number>>> } | null = null;
  return {
    async timesRun(targetId) {
      if (counted === null || now() - counted.at > lifetimeMs) {
        counted = { at: now(), byTarget: countCommandsByTarget(history, linesRead) };
        counted.byTarget.catch(() => (counted = null));
      }
      return (await counted.byTarget).get(targetId) ?? new Map();
    },
  };
}

async function countCommandsByTarget(
  history: Pick<History, "query">,
  linesRead: number,
): Promise<Map<string, Map<string, number>>> {
  const byTarget = new Map<string, Map<string, number>>();
  for (const entry of await history.query("", linesRead)) {
    const counts = byTarget.get(entry.targetId) ?? new Map<string, number>();
    byTarget.set(entry.targetId, counts);
    for (const name of commandNamesIn(entry.line)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return byTarget;
}

function commandNamesIn(line: string): string[] {
  return parseLine(line).commands.flatMap(({ words }) =>
    words[0] === undefined ? [] : [unquoteWord(words[0].text)],
  );
}

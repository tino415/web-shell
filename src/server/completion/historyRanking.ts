import { parseLine, unquoteWord } from "../../shared/shell";
import type { History } from "../session/history";
import type { CommandRanking } from "./commands";

export interface HistoryRankingOptions {
  entriesRead?: number;
  lifetimeMs?: number;
  now?: () => number;
}

type CountsByTarget = Map<string, Map<string, number>>;

export function historyRanking(
  history: Pick<History, "newest" | "onAppend">,
  options: HistoryRankingOptions = {},
): CommandRanking {
  const entriesRead = options.entriesRead ?? 5_000;
  const lifetimeMs = options.lifetimeMs ?? 30_000;
  const now = options.now ?? Date.now;
  let counted: { at: number; byTarget: Promise<CountsByTarget> } | null = null;
  history.onAppend(() => (counted = null));
  return {
    async timesRun(targetId) {
      if (counted === null || now() - counted.at > lifetimeMs) {
        const byTarget = countCommandsByTarget(history, entriesRead);
        counted = { at: now(), byTarget };
        byTarget.catch(() => {
          if (counted?.byTarget === byTarget) counted = null;
        });
      }
      return (await counted.byTarget).get(targetId) ?? new Map();
    },
  };
}

async function countCommandsByTarget(
  history: Pick<History, "newest">,
  entriesRead: number,
): Promise<CountsByTarget> {
  const byTarget: CountsByTarget = new Map();
  for (const entry of await history.newest(entriesRead)) {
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

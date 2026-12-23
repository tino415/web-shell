import { parseLine, unquoteWord } from "../../shared/shell";
import type { History } from "../session/history";
import type { UsageRanking } from "./ranking";

export interface HistoryRankingOptions {
  entriesRead?: number;
  lifetimeMs?: number;
  now?: () => number;
}

type CommandWords = readonly string[];

type CommandsByTarget = Map<string, CommandWords[]>;

export function historyRanking(
  history: Pick<History, "newest" | "onAppend">,
  options: HistoryRankingOptions = {},
): UsageRanking {
  const entriesRead = options.entriesRead ?? 5_000;
  const lifetimeMs = options.lifetimeMs ?? 30_000;
  const now = options.now ?? Date.now;
  let read: { at: number; byTarget: Promise<CommandsByTarget> } | null = null;
  history.onAppend(() => (read = null));
  const commandsRanOn = async (targetId: string): Promise<CommandWords[]> => {
    if (read === null || now() - read.at > lifetimeMs) {
      const byTarget = commandsByTarget(history, entriesRead);
      read = { at: now(), byTarget };
      byTarget.catch(() => {
        if (read?.byTarget === byTarget) read = null;
      });
    }
    return (await read.byTarget).get(targetId) ?? [];
  };
  return {
    async timesRun(targetId) {
      return timesFollowing(await commandsRanOn(targetId), []);
    },
    async timesFollowed(targetId, wordsBefore) {
      return timesFollowing(await commandsRanOn(targetId), wordsBefore);
    },
  };
}

async function commandsByTarget(
  history: Pick<History, "newest">,
  entriesRead: number,
): Promise<CommandsByTarget> {
  const byTarget: CommandsByTarget = new Map();
  for (const entry of await history.newest(entriesRead)) {
    const commands = byTarget.get(entry.targetId) ?? [];
    byTarget.set(entry.targetId, commands);
    commands.push(...commandWordsIn(entry.line));
  }
  return byTarget;
}

function commandWordsIn(line: string): CommandWords[] {
  return parseLine(line)
    .commands.map(({ words }) => words.map((word) => unquoteWord(word.text)))
    .filter((words) => words.length > 0);
}

function timesFollowing(
  commands: readonly CommandWords[],
  wordsBefore: readonly string[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const words of commands) {
    const next = words[wordsBefore.length];
    if (next === undefined || !wordsBefore.every((word, index) => words[index] === word)) continue;
    counts.set(next, (counts.get(next) ?? 0) + 1);
  }
  return counts;
}

import type { Candidate } from "../../shared/completion";
import { unquoteWord } from "../../shared/shell";

export interface UsageRanking {
  timesRun(targetId: string): Promise<ReadonlyMap<string, number>>;
  timesFollowed(
    targetId: string,
    wordsBefore: readonly string[],
  ): Promise<ReadonlyMap<string, number>>;
}

export function rankByUse(
  candidates: readonly Candidate[],
  timesUsed: ReadonlyMap<string, number>,
): Candidate[] {
  if (timesUsed.size === 0) return [...candidates];
  const uses = new Map(
    candidates.map((candidate) => [
      candidate,
      timesUsed.get(unquoteWord(candidate.insertText)) ?? 0,
    ]),
  );
  return [...candidates].sort((a, b) => uses.get(b)! - uses.get(a)!);
}

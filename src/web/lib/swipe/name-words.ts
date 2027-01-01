import type { Candidate } from "../kernel/contract";
import type { Layout, Point } from "./key-layout";
import { wordsSwiped, type Spelt } from "./swipe-match";

interface Spelling extends Spelt {
  candidate: Candidate;
}

export function candidatesSwiped(
  trail: readonly Point[],
  candidates: readonly Candidate[],
  layout: Layout,
): Candidate[] {
  const cheapestFirst = wordsSwiped(trail, candidates.flatMap(spellingsOf), layout);
  return [...new Set(cheapestFirst.map(({ word }) => word.candidate))];
}

function spellingsOf(candidate: Candidate): Spelling[] {
  const { value, label = value } = candidate;
  return [...new Set([value, label])].map((spelt) => ({
    label: spelt,
    kind: "command",
    candidate,
  }));
}

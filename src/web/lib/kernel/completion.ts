import type { Candidate, CompletionSource } from "./contract";

export function completionFrom(candidates: readonly (string | Candidate)[]): CompletionSource {
  const all = candidates.map(asCandidate);
  return (input) => {
    const wanted = input.toLowerCase();
    const prefixMatches = all.filter((candidate) => folded(candidate).startsWith(wanted));
    const insideMatches = all.filter(
      (candidate) => !folded(candidate).startsWith(wanted) && folded(candidate).includes(wanted),
    );
    return [...prefixMatches, ...insideMatches];
  };
}

export function longestCommonPrefix(texts: readonly string[]): string {
  const [first, ...rest] = texts;
  if (first === undefined) return "";
  const characters = [...first];
  let common = first;
  for (const text of rest) {
    while (!text.startsWith(common)) {
      characters.pop();
      common = characters.join("");
    }
  }
  return common;
}

function asCandidate(candidate: string | Candidate): Candidate {
  return typeof candidate === "string" ? { value: candidate } : candidate;
}

function folded(candidate: Candidate): string {
  return candidate.value.toLowerCase();
}

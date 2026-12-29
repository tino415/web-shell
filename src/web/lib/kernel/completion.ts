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
  let length = first.length;
  for (const text of rest) {
    while (length > 0 && !text.startsWith(first.slice(0, length))) length -= 1;
  }
  return first.slice(0, length);
}

function asCandidate(candidate: string | Candidate): Candidate {
  return typeof candidate === "string" ? { value: candidate } : candidate;
}

function folded(candidate: Candidate): string {
  return candidate.value.toLowerCase();
}

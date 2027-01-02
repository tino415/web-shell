import type { Candidate, CompletionSource } from "./contract";

export function completionFrom(
  candidates: readonly (string | Candidate)[],
  spelling: (text: string) => string = (text) => text.toLowerCase(),
): CompletionSource {
  const all = candidates.map(asCandidate);
  return (input) => {
    const wanted = spelling(input);
    const starts = (candidate: Candidate) => spelling(candidate.value).startsWith(wanted);
    const holds = (candidate: Candidate) => spelling(candidate.value).includes(wanted);
    return [...all.filter(starts), ...all.filter((each) => !starts(each) && holds(each))];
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

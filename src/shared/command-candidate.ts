import type { Candidate } from "./completion";
import { quoteWord } from "./shell";

export function commandCandidate(name: string): Candidate {
  return {
    insertText: quoteWord(name),
    label: name,
    kind: "command",
    source: "commands",
    appendSpace: true,
  };
}

import type { Candidate, CompletionRequest, CompletionResult } from "../../../shared/completion";
import type { LineEdit } from "../../../shared/shell";
import { distinctCandidates, narrowCandidates } from "./candidate-groups";
import type { Answered } from "./latest-request.svelte";

export type ReplaceRange = Pick<CompletionResult, "replaceStart" | "replaceEnd">;

export type CompletionAnswer = Answered<CompletionRequest, CompletionResult>;

export interface Offer {
  range: ReplaceRange;
  typed: string;
  candidates: Candidate[];
  exact: boolean;
}

export function offerFor(answer: CompletionAnswer | null, edit: LineEdit): Offer | null {
  if (answer === null) return null;
  if (answeredExactly(answer, edit)) return exactOffer(answer.result, edit);
  if (onlyTheWordGrew(answer, edit)) return narrowedOffer(answer.result, edit);
  return null;
}

function answeredExactly({ query }: CompletionAnswer, edit: LineEdit): boolean {
  return query.line === edit.line && query.cursor === edit.cursor;
}

function onlyTheWordGrew({ query, result }: CompletionAnswer, edit: LineEdit): boolean {
  const start = result.replaceStart;
  const bothAtEnd = query.cursor === query.line.length && edit.cursor === edit.line.length;
  return (
    bothAtEnd &&
    edit.line.length >= start &&
    edit.line.slice(0, start) === query.line.slice(0, start) &&
    isOneBareWord(query.line.slice(start)) &&
    isOneBareWord(edit.line.slice(start))
  );
}

function exactOffer(result: CompletionResult, edit: LineEdit): Offer {
  return {
    range: { replaceStart: result.replaceStart, replaceEnd: result.replaceEnd },
    typed: edit.line.slice(result.replaceStart, edit.cursor),
    candidates: distinctCandidates(result.candidates),
    exact: true,
  };
}

function narrowedOffer(result: CompletionResult, edit: LineEdit): Offer {
  const typed = edit.line.slice(result.replaceStart);
  return {
    range: { replaceStart: result.replaceStart, replaceEnd: edit.line.length },
    typed,
    candidates: narrowCandidates(distinctCandidates(result.candidates), typed),
    exact: false,
  };
}

function isOneBareWord(text: string): boolean {
  return /^[^\s|&;<>()]*$/.test(text);
}

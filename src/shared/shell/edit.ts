import type { Candidate, CompletionResult } from "../completion";
import type { Span } from "./tokenize";

export interface LineEdit {
  line: string;
  cursor: number;
}

export function replaceToken(line: string, token: Span, raw: string): LineEdit {
  const { start, end } = clampSpan(line, token);
  return splice(line, start, end, raw);
}

export function removeToken(line: string, token: Span): LineEdit {
  const { start, end } = clampSpan(line, token);
  const spaceAfter = /^[ \t]+/.exec(line.slice(end))?.[0].length ?? 0;
  if (spaceAfter > 0) return splice(line, start, end + spaceAfter, "");
  const spaceBefore = /[ \t]+$/.exec(line.slice(0, start))?.[0].length ?? 0;
  const wouldJoinNeighbours = spaceBefore === 0 && start > 0 && end < line.length;
  if (wouldJoinNeighbours) return splice(line, start, end, " ");
  return splice(line, start - spaceBefore, end, "");
}

export function appendWord(line: string, raw: string): LineEdit {
  const endsBetweenWords = line === "" || /(?<!\\)[ \t\n]$/.test(line);
  const separator = endsBetweenWords ? "" : " ";
  const appended = line + separator + raw;
  return { line: appended, cursor: appended.length };
}

export function applyCandidate(
  line: string,
  range: Pick<CompletionResult, "replaceStart" | "replaceEnd">,
  candidate: Pick<Candidate, "insertText" | "appendSpace">,
): LineEdit {
  const { start, end } = clampSpan(line, { start: range.replaceStart, end: range.replaceEnd });
  const inserted = splice(line, start, end, candidate.insertText);
  if (!candidate.appendSpace) return inserted;
  const spaceAlreadyFollows = /^[ \t]/.test(line.slice(end));
  if (spaceAlreadyFollows) return { line: inserted.line, cursor: inserted.cursor + 1 };
  return splice(inserted.line, inserted.cursor, inserted.cursor, " ");
}

function splice(line: string, start: number, end: number, inserted: string): LineEdit {
  return {
    line: line.slice(0, start) + inserted + line.slice(end),
    cursor: start + inserted.length,
  };
}

function clampSpan(line: string, span: Span): Span {
  const start = clampOffset(line, span.start);
  return { start, end: Math.max(start, clampOffset(line, span.end)) };
}

function clampOffset(line: string, offset: number): number {
  return Math.min(Math.max(Math.trunc(offset) || 0, 0), line.length);
}

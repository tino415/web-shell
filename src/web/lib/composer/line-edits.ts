import {
  appendWord,
  completionContext,
  parseLine,
  quoteWord,
  removeToken,
  replaceToken,
  tokenize,
  type LineEdit,
  type Span,
  type Token,
} from "../../../shared/shell";
import { maxLineLength } from "../../../shared/line-limit";

export const emptyEdit: LineEdit = { line: "", cursor: 0 };

export function wordAtCursor(edit: LineEdit): Span & { raw: string } {
  const { word } = completionContext(edit.line, edit.cursor);
  return { start: word.start, end: edit.cursor, raw: edit.line.slice(word.start, edit.cursor) };
}

export function replaceWordAtCursor(edit: LineEdit, raw: string): LineEdit {
  const word = wordAtCursor(edit);
  return splice(edit.line, word.start, word.end, raw);
}

export function insertLiteralWord(edit: LineEdit, text: string): LineEdit {
  const word = wordAtCursor(edit);
  const head = edit.line.slice(0, word.start) + quoteWord(text) + " ";
  const rest = edit.line.slice(word.end).replace(/^[ \t]+/, "");
  return { line: head + rest, cursor: head.length };
}

export function appendPickedWord(line: string, text: string): string | undefined {
  const raw = quotedKeepingHome(text);
  const appended = appendWord(line, raw).line;
  if (appended.length >= maxLineLength || !endsInItsOwnWord(appended, raw)) return undefined;
  return appended + " ";
}

export function insertWordAtCursor(edit: LineEdit, raw: string): LineEdit | undefined {
  const place = placeForWord(edit);
  const head = appendWord(edit.line.slice(0, place), raw).line;
  const rest = edit.line.slice(place);
  const separator = rest === "" || /^[ \t\n]/.test(rest) ? "" : " ";
  const line = head + separator + rest;
  if (line.length > maxLineLength || !endsInItsOwnWord(head, raw)) return undefined;
  return { line, cursor: head.length };
}

export function gapAfterWordAtCursor(edit: LineEdit): LineEdit {
  const after = withGapAtCursor({ line: edit.line, cursor: placeForWord(edit) });
  return wordAtCursor(after).raw === "" ? after : edit;
}

export function insertAfterWordAtCursor(edit: LineEdit, raw: string): LineEdit {
  const place = placeForWord(edit);
  return splice(edit.line, place, place, " " + raw);
}

export function insertAtCursorApart(edit: LineEdit, raw: string): LineEdit {
  const runsIntoTheNextWord = !/\s$/.test(raw) && /^\S/.test(edit.line.slice(edit.cursor));
  const { line, cursor } = splice(edit.line, edit.cursor, edit.cursor, raw);
  return runsIntoTheNextWord ? { ...splice(line, cursor, cursor, " "), cursor } : { line, cursor };
}

function placeForWord({ line, cursor }: LineEdit): number {
  const around = tokenAround(line, cursor);
  if (around === undefined) return cursor;
  if (around.kind === "redirect") return around.start;
  if (around.kind !== "word") return around.end;
  const places = Array.from({ length: around.end - cursor }, (_, index) => cursor + index);
  return places.find((place) => isGapInside(line, place)) ?? around.end;
}

function tokenAround(line: string, cursor: number): Token | undefined {
  const { commandStart } = completionContext(line, cursor);
  const tokens = [...tokenize(line, commandStart).tokens, ...tokenize(line).tokens];
  return tokens.find(({ start, end }) => start < cursor && cursor < end);
}

function isGapInside(line: string, place: number): boolean {
  const before = line.slice(0, place);
  const betweenWords = wordAtEnd(before) === "" || /[ \t\n;&|<>()`]/.test(line[place]!);
  return betweenWords && endsInItsOwnWord(appendWord(before, "word").line, "word");
}

function endsInItsOwnWord(line: string, raw: string): boolean {
  return wordAtEnd(line) === raw;
}

function wordAtEnd(line: string): string {
  const { raw } = completionContext(line, line.length).word;
  const openArray = /^\w+(\[[^\]]*\])?\+?=\(/.exec(raw)?.[0];
  return openArray === undefined ? raw : wordAtEnd(raw.slice(openArray.length));
}

function quotedKeepingHome(text: string): string {
  if (text === "~" || text === "~/") return text;
  return text.startsWith("~/") ? "~/" + quoteWord(text.slice(2)) : quoteWord(text);
}

export function insertOperator(edit: LineEdit, operator: string): LineEdit {
  const before = edit.line.slice(0, edit.cursor).trimEnd();
  const after = edit.line.slice(edit.cursor).trimStart();
  const head = (before === "" ? "" : before + " ") + operator + " ";
  return { line: head + after, cursor: head.length };
}

export function removeTokenBeforeCursor(edit: LineEdit): LineEdit {
  const token = parseLine(edit.line).tokens.findLast((candidate) => candidate.start < edit.cursor);
  if (token === undefined) return edit;
  return replaceTokenKeepingCursor(edit, token, "");
}

export function replaceTokenKeepingCursor(edit: LineEdit, token: Span, raw: string): LineEdit {
  const result = raw === "" ? removeToken(edit.line, token) : replaceToken(edit.line, token, raw);
  return { line: result.line, cursor: cursorAfterTokenEdit(edit, token, result) };
}

export function withGapAtCursor(edit: LineEdit): LineEdit {
  const before = edit.line.slice(0, edit.cursor);
  if (before === "" || /\s$/.test(before)) return edit;
  if (/^[ \t]/.test(edit.line.slice(edit.cursor))) return { ...edit, cursor: edit.cursor + 1 };
  return splice(edit.line, edit.cursor, edit.cursor, " ");
}

export function withoutBreaksBetweenWords(raw: string): string {
  const breaks = tokenize(raw).tokens.filter(({ text }) => text === "\n");
  return breaks.reduceRight((kept, { start, end }) => kept.slice(0, start) + kept.slice(end), raw);
}

export function withoutTrailingGap(line: string): string {
  return line.replace(/(?<!\\)[ \t]+$/, "");
}

export function lineAtEnd(line: string): LineEdit {
  return { line, cursor: line.length };
}

export function clampCursor(edit: LineEdit): LineEdit {
  return { line: edit.line, cursor: Math.min(Math.max(edit.cursor, 0), edit.line.length) };
}

function cursorAfterTokenEdit(previous: LineEdit, token: Span, result: LineEdit): number {
  const wasAtEnd = previous.cursor >= previous.line.length;
  if (wasAtEnd) return result.line.length;
  if (previous.cursor <= token.start) return previous.cursor;
  if (previous.cursor > token.end) {
    return previous.cursor + result.line.length - previous.line.length;
  }
  return result.cursor;
}

function splice(line: string, start: number, end: number, inserted: string): LineEdit {
  return {
    line: line.slice(0, start) + inserted + line.slice(end),
    cursor: start + inserted.length,
  };
}

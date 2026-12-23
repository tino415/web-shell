import { parseTokens, type SimpleCommand } from "./parse";
import { unquoteWord } from "./quote";
import { tokenize, type Span, type Token } from "./tokenize";
import { assignmentValueOffset, scanWord, type OpenFrame, type ScannedWord } from "./word";

export type CompletionPosition = "command" | "argument" | "redirect-target" | "variable" | "none";

export type WordQuote = "none" | "single" | "double";

export interface CursorWord extends Span {
  raw: string;
  unquoted: string;
  quote: WordQuote;
}

export interface CompletionContext {
  position: CompletionPosition;
  commandStart: number;
  commandLine: string;
  commandWords: string[];
  wordIndex: number;
  word: CursorWord;
  assignmentValue?: CursorWord;
}

export function completionContext(line: string, cursor: number): CompletionContext {
  const end = Math.min(Math.max(Math.trunc(cursor) || 0, 0), line.length);
  return contextFrom(line.slice(0, end), 0);
}

function contextFrom(beforeCursor: string, from: number): CompletionContext {
  const cursor = beforeCursor.length;
  const { tokens } = tokenize(beforeCursor, from);
  const last = tokens.at(-1);
  const touching = last?.end === cursor ? last : undefined;
  if (touching?.kind === "comment" || touching?.kind === "heredoc-body") {
    return outsideAnyCommand(cursor);
  }
  if (touching?.kind !== "word") {
    return wordContext(beforeCursor, [...tokens, emptyWordAt(cursor)], null);
  }
  const scanned = scanWord(beforeCursor, touching.start);
  const enclosingCommand = scanned.unclosed.findLast(isCommandFrame);
  if (enclosingCommand !== undefined)
    return contextFrom(beforeCursor, enclosingCommand.contentStart);
  return wordContext(beforeCursor, tokens, scanned);
}

function wordContext(
  beforeCursor: string,
  tokens: Token[],
  scanned: ScannedWord | null,
): CompletionContext {
  const cursor = beforeCursor.length;
  const cursorToken = tokens.at(-1)!;
  const { commands } = parseTokens(tokens, cursor, false);
  const place = placeOf(cursorToken, commands.at(-1));
  const commandStart = place.wordsBefore[0]?.start ?? cursorToken.start;
  const commandWords = place.wordsBefore.map((word) => unquoteWord(word.text));
  const quote = quoteAtEnd(scanned?.unclosed ?? []);
  const common = {
    commandStart,
    commandLine: beforeCursor.slice(commandStart),
    commandWords,
    wordIndex: commandWords.length,
  };
  const variableStart = scanned?.trailingVariableStart ?? null;
  if (variableStart !== null) {
    const raw = beforeCursor.slice(variableStart);
    const name = raw.replace(/^\$\{?/, "");
    return {
      ...common,
      position: "variable",
      word: { start: variableStart, end: cursor, raw, unquoted: name, quote },
    };
  }
  const insideParameter = scanned?.unclosed.at(-1)?.kind === "parameter";
  const word: CursorWord = {
    start: cursorToken.start,
    end: cursor,
    raw: cursorToken.text,
    unquoted: unquoteWord(cursorToken.text),
    quote,
  };
  const assignmentValue =
    place.inAssignment && !insideParameter ? assignmentValueOf(word) : undefined;
  return {
    ...common,
    position: insideParameter ? "none" : place.position,
    word,
    ...(assignmentValue === undefined ? {} : { assignmentValue }),
  };
}

function assignmentValueOf(word: CursorWord): CursorWord | undefined {
  const offset = assignmentValueOffset(word.raw);
  if (offset === null) return undefined;
  const raw = word.raw.slice(offset);
  return { ...word, start: word.start + offset, raw, unquoted: unquoteWord(raw) };
}

function placeOf(
  cursorToken: Token,
  command: SimpleCommand | undefined,
): { position: CompletionPosition; wordsBefore: Token[]; inAssignment?: true } {
  if (command === undefined) return { position: "command", wordsBefore: [] };
  const index = command.words.findIndex((word) => sameSpan(word, cursorToken));
  if (index === 0) return { position: "command", wordsBefore: [] };
  if (index > 0) return { position: "argument", wordsBefore: command.words.slice(0, index) };
  if (command.redirects.some(({ target }) => target !== null && sameSpan(target, cursorToken))) {
    return { position: "redirect-target", wordsBefore: command.words };
  }
  if (command.assignments.some((assignment) => sameSpan(assignment, cursorToken))) {
    return { position: "none", wordsBefore: [], inAssignment: true };
  }
  return { position: "command", wordsBefore: [] };
}

function quoteAtEnd(unclosed: OpenFrame[]): WordQuote {
  const quote = unclosed.findLast(
    ({ kind }) => kind === "single" || kind === "ansi" || kind === "double",
  );
  if (quote === undefined) return "none";
  return quote.kind === "double" ? "double" : "single";
}

function isCommandFrame(frame: OpenFrame): boolean {
  return frame.kind === "command" || frame.kind === "backtick";
}

function sameSpan(a: Span, b: Span): boolean {
  return a.start === b.start && a.end === b.end;
}

function emptyWordAt(cursor: number): Token {
  return { kind: "word", start: cursor, end: cursor, text: "" };
}

function outsideAnyCommand(cursor: number): CompletionContext {
  return {
    position: "none",
    commandStart: cursor,
    commandLine: "",
    commandWords: [],
    wordIndex: 0,
    word: { start: cursor, end: cursor, raw: "", unquoted: "", quote: "none" },
  };
}

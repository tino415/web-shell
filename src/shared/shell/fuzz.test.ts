import { expect, test } from "vitest";
import {
  completionContext,
  isPlainLiteral,
  parseLine,
  quoteWord,
  unquoteWord,
  type ParsedLine,
} from "./index";

const fragments = [
  "a",
  "ls",
  "-l",
  "x=1",
  " ",
  " ",
  "\t",
  "\n",
  "'",
  '"',
  "\\",
  "$",
  "$(",
  "${",
  "$'",
  "$((",
  "`",
  "(",
  ")",
  "{",
  "}",
  "[",
  "]",
  "|",
  "||",
  "|&",
  "&",
  "&&",
  ";",
  ";;",
  "<",
  ">",
  ">>",
  "2>",
  "2>&1",
  "&>",
  "<<",
  "<<<",
  "<(",
  "#",
  "~",
  "*",
  "?",
  "!",
  "@(",
  "=",
  "do",
  "if",
  "EOF",
  "é",
  "😀",
  "\u0000",
];

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generatedLines(count: number, seed: number): string[] {
  const random = seededRandom(seed);
  const randomFragment = () => fragments[Math.floor(random() * fragments.length)]!;
  return Array.from({ length: count }, () => {
    const length = Math.floor(random() * 24);
    return Array.from({ length }, randomFragment).join("");
  });
}

function expectSpansInsideAndApart(line: string, parsed: ParsedLine): void {
  let previousEnd = 0;
  for (const token of parsed.tokens) {
    expect(token.start).toBeGreaterThanOrEqual(previousEnd);
    expect(token.end).toBeGreaterThan(token.start);
    expect(token.end).toBeLessThanOrEqual(line.length);
    expect(token.text).toBe(line.slice(token.start, token.end));
    previousEnd = token.end;
  }
  for (const command of parsed.commands) {
    expect(command.start).toBeGreaterThanOrEqual(0);
    expect(command.end).toBeLessThanOrEqual(line.length);
    expect(command.start).toBeLessThanOrEqual(command.end);
  }
}

const lines = generatedLines(3000, 20261223);

test("parseLine never throws and its spans lie inside the line without overlapping", () => {
  for (const line of lines) {
    expectSpansInsideAndApart(line, parseLine(line));
  }
});

test("completionContext never throws and describes the text before the cursor", () => {
  for (const line of lines) {
    for (let cursor = 0; cursor <= line.length; cursor++) {
      const context = completionContext(line, cursor);
      expect(context.word.end).toBe(cursor);
      expect(context.word.start).toBeLessThanOrEqual(cursor);
      expect(context.word.raw).toBe(line.slice(context.word.start, cursor));
      expect(context.commandStart).toBeLessThanOrEqual(cursor);
      expect(context.commandLine).toBe(line.slice(context.commandStart, cursor));
      expect(context.wordIndex).toBe(context.commandWords.length);
    }
  }
});

test("quoting round-trips every generated string", () => {
  for (const text of lines) {
    expect(unquoteWord(quoteWord(text))).toBe(text);
    expect(isPlainLiteral(quoteWord(text))).toBe(true);
    unquoteWord(text);
    isPlainLiteral(text);
  }
});

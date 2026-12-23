export interface CompletionWords {
  before: string;
  after: string;
  words: string[];
  cword: number;
  inCommandPosition: boolean;
  commandName: string;
  currentWord: string;
  previousWord: string;
  wordToMatch: string;
  replacedPrefix: string;
}

interface Piece {
  start: number;
  end: number;
  shellWord: number;
  isBreak: boolean;
}

const blanks = " \t\n";
const wordBreaks = "><=;|&(:";

export function completionWords(line: string, cursorAt: number): CompletionWords {
  const cursor = Math.max(0, Math.min(line.length, cursorAt));
  const pieces = splitPieces(line);
  const words = pieces.map((piece) => line.slice(piece.start, piece.end));
  const found = pieces.findIndex((piece) => piece.start <= cursor && cursor <= piece.end);
  const cword = found >= 0 ? found : pieces.filter((piece) => piece.end < cursor).length;
  const current = pieces[found] ?? emptyPieceAt(cursor, pieces[cword - 1]);
  if (found < 0) words.splice(cword, 0, "");
  const shellWordStart = found < 0 ? cursor : firstPieceOf(pieces, current.shellWord).start;
  const readlineWordStart = current.isBreak ? cursor : current.start;
  const currentWord = line.slice(readlineWordStart, cursor);
  return {
    before: line.slice(0, cursor),
    after: line.slice(cursor),
    words,
    cword,
    inCommandPosition: current.shellWord === 0,
    commandName: unquote(shellWordText(line, pieces, 0)),
    currentWord,
    previousWord: words[cword - 1] ?? "",
    wordToMatch: unquote(currentWord),
    replacedPrefix: unquote(line.slice(shellWordStart, readlineWordStart)),
  };
}

function emptyPieceAt(cursor: number, previous: Piece | undefined): Piece {
  const shellWord = previous ? previous.shellWord + 1 : 0;
  return { start: cursor, end: cursor, shellWord, isBreak: false };
}

function firstPieceOf(pieces: Piece[], shellWord: number): Piece {
  return pieces.find((piece) => piece.shellWord === shellWord) as Piece;
}

function shellWordText(line: string, pieces: Piece[], shellWord: number): string {
  const inWord = pieces.filter((piece) => piece.shellWord === shellWord);
  const first = inWord[0];
  const last = inWord[inWord.length - 1];
  return first && last ? line.slice(first.start, last.end) : "";
}

function splitPieces(line: string): Piece[] {
  const pieces: Piece[] = [];
  let current: Piece | null = null;
  let shellWord = -1;
  let inShellWord = false;
  let index = 0;
  while (index < line.length) {
    const character = line.charAt(index);
    if (blanks.includes(character)) {
      if (current) pieces.push(current);
      current = null;
      inShellWord = false;
      index += 1;
      continue;
    }
    if (!inShellWord) {
      shellWord += 1;
      inShellWord = true;
    }
    const isBreak = wordBreaks.includes(character);
    if (current && current.isBreak !== isBreak) {
      pieces.push(current);
      current = null;
    }
    current ??= { start: index, end: index, shellWord, isBreak };
    index = isBreak ? index + 1 : quotedUnitAt(line, index).end;
    current.end = index;
  }
  if (current) pieces.push(current);
  return pieces;
}

type QuoteKind = "none" | "backslash" | "single" | "double" | "ansi-c";

interface QuotedUnit {
  kind: QuoteKind;
  contentStart: number;
  contentEnd: number;
  end: number;
}

function quotedUnitAt(text: string, start: number): QuotedUnit {
  const character = text.charAt(start);
  if (character === "\\") return backslashUnit(text, start);
  if (character === "'")
    return closedBy(text, "single", start + 1, (from) => text.indexOf("'", from));
  if (character === "$" && text.charAt(start + 1) === "'") {
    return closedBy(text, "ansi-c", start + 2, (from) => unescapedQuote(text, from, "'"));
  }
  if (character === '"') {
    return closedBy(text, "double", start + 1, (from) => unescapedQuote(text, from, '"'));
  }
  return { kind: "none", contentStart: start, contentEnd: start + 1, end: start + 1 };
}

function backslashUnit(text: string, start: number): QuotedUnit {
  const end = Math.min(text.length, start + 2);
  return { kind: "backslash", contentStart: start + 1, contentEnd: end, end };
}

function closedBy(
  text: string,
  kind: QuoteKind,
  contentStart: number,
  findClosingQuote: (from: number) => number,
): QuotedUnit {
  const closing = findClosingQuote(contentStart);
  if (closing < 0) return { kind, contentStart, contentEnd: text.length, end: text.length };
  return { kind, contentStart, contentEnd: closing, end: closing + 1 };
}

function unescapedQuote(text: string, from: number, quote: string): number {
  for (let index = from; index < text.length; index += 1) {
    if (text.charAt(index) === "\\") index += 1;
    else if (text.charAt(index) === quote) return index;
  }
  return -1;
}

export function unquote(text: string): string {
  let value = "";
  for (let index = 0; index < text.length;) {
    const unit = quotedUnitAt(text, index);
    value += unquotedContent(unit.kind, text.slice(unit.contentStart, unit.contentEnd));
    index = unit.end;
  }
  return value;
}

function unquotedContent(kind: QuoteKind, content: string): string {
  switch (kind) {
    case "backslash":
      return content === "\n" ? "" : content;
    case "double":
      return content.replace(/\\([$`"\\\n])/g, (_, escaped: string) =>
        escaped === "\n" ? "" : escaped,
      );
    case "ansi-c":
      return decodeAnsiC(content);
    default:
      return content;
  }
}

const ansiCEscapes: Record<string, string> = {
  a: "\x07",
  b: "\b",
  e: "\x1b",
  E: "\x1b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
  "\\": "\\",
  "'": "'",
  '"': '"',
  "?": "?",
};

const ansiCEscape =
  /\\(?:([0-7]{1,3})|x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|U([0-9a-fA-F]{1,8})|c(.)|(.))/gs;

function decodeAnsiC(content: string): string {
  return content.replace(
    ansiCEscape,
    (
      whole: string,
      octal?: string,
      hex?: string,
      short?: string,
      long?: string,
      control?: string,
      other?: string,
    ) => {
      if (octal) return String.fromCharCode(parseInt(octal, 8) & 0xff);
      if (hex) return String.fromCharCode(parseInt(hex, 16));
      const codePoint = short ?? long;
      if (codePoint) return String.fromCodePoint(Math.min(parseInt(codePoint, 16), 0x10ffff));
      if (control) return String.fromCharCode(control.charCodeAt(0) & 0x1f);
      return (other !== undefined && ansiCEscapes[other]) || whole;
    },
  );
}

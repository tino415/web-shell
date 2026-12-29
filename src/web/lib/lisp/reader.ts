import {
  ReadError,
  type Comment,
  type PartialTree,
  type PrefixKind,
  type Span,
  type SyntaxNode,
  type SyntaxTree,
  type UnreadablePart,
} from "./syntax";
import { isDelimiter, looksLikeNumber } from "./tokens";

export class EndOfInputError extends ReadError {}

class MissingBracketError extends EndOfInputError {
  constructor(
    readonly bracket: ")" | "]",
    opener: number,
  ) {
    super(`Missing ${bracket}`, opener);
  }
}

export function readSource(source: string): SyntaxTree {
  return new Reader(source).readAll();
}

export function readWhatReads(source: string): PartialTree {
  return new Reader(source).readAllThatReads();
}

export function closeBrackets(text: string): string | undefined {
  const brackets = missingBrackets(text);
  if (!brackets) return undefined;
  const closed = text + brackets;
  return readsWhole(closed) ? closed : `${text}\n${brackets}`;
}

function missingBrackets(text: string): string | undefined {
  let brackets = "";
  let error = readErrorIn(text);
  while (error) {
    if (!(error instanceof MissingBracketError)) return undefined;
    brackets += error.bracket;
    error = readErrorIn(`${text}\n${brackets}`);
  }
  return brackets;
}

function readsWhole(text: string): boolean {
  return readErrorIn(text) === undefined;
}

function readErrorIn(text: string, start = 0): ReadError | undefined {
  try {
    new Reader(text, start).readAll();
    return undefined;
  } catch (error) {
    if (error instanceof ReadError) return error;
    throw error;
  }
}

function unreadablePartFrom(
  source: string,
  start: number,
  error: ReadError,
  stringsRead: readonly Span[],
): UnreadablePart {
  const strings = stringsRead.filter((each) => isDelimiter(source[each.end]));
  const end = endOfClosersAt(source, start) ?? endOfUnreadable(source, start, strings);
  const { message, position } = readErrorIn(source.slice(0, end), start) ?? error;
  return { start, end, message, position };
}

function endOfClosersAt(source: string, start: number): number | undefined {
  const closers = /[)\]]+/y;
  closers.lastIndex = start;
  return closers.test(source) ? closers.lastIndex : undefined;
}

function endOfUnreadable(source: string, start: number, strings: readonly Span[]): number {
  const nextForm = nextFormAtLineStart(source, start, strings);
  const lines = source.slice(start, nextForm === -1 ? undefined : nextForm).split("\n");
  while (lines.length > 1 && /^(?:;.*|\s*)$/.test(lines.at(-1) ?? "")) lines.pop();
  return start + lines.join("\n").trimEnd().length;
}

function nextFormAtLineStart(source: string, start: number, strings: readonly Span[]): number {
  let next = source.indexOf("\n(", start);
  while (next !== -1) {
    const around = strings.find((each) => each.start < next && next < each.end);
    if (!around) return next;
    next = source.indexOf("\n(", around.end);
  }
  return -1;
}

const STRING_ESCAPES: Record<string, string> = {
  n: "\n",
  t: "\t",
  r: "\r",
  e: "\x1b",
  s: " ",
  "\\": "\\",
  '"': '"',
  "\n": "",
};

const CHARACTER_ESCAPES: Record<string, number> = {
  n: 10,
  t: 9,
  r: 13,
  e: 27,
  s: 32,
  d: 127,
};

class Reader {
  private readonly comments: Comment[] = [];
  private strings: Span[] = [];

  constructor(
    private readonly source: string,
    private position = 0,
  ) {}

  readAll(): SyntaxTree {
    const forms: SyntaxNode[] = [];
    while (this.skipBlanks()) forms.push(this.readForm());
    return { source: this.source, forms, comments: this.comments };
  }

  readAllThatReads(): PartialTree {
    const forms: SyntaxNode[] = [];
    const unreadable: UnreadablePart[] = [];
    while (this.skipBlanks()) {
      const start = this.position;
      this.strings = [];
      try {
        forms.push(this.readForm());
      } catch (error) {
        if (!(error instanceof ReadError)) throw error;
        const part = unreadablePartFrom(this.source, start, error, this.strings);
        unreadable.push(part);
        this.continueFrom(part.end);
      }
    }
    return { source: this.source, forms, comments: this.comments, unreadable };
  }

  private continueFrom(position: number): void {
    while ((this.comments.at(-1)?.start ?? -1) >= position) this.comments.pop();
    this.position = position;
  }

  private readForm(): SyntaxNode {
    if (!this.skipBlanks()) throw new EndOfInputError("End of input", this.position);
    const start = this.position;
    const char = this.source[start];
    switch (char) {
      case "(":
        return this.readList(start);
      case "[":
        return this.readVector(start);
      case ")":
      case "]":
        throw new ReadError(`Unexpected ${char}`, start);
      case '"':
        return this.readString(start);
      case "'":
        return this.readPrefix(start, "quote", 1);
      case "`":
        return this.readPrefix(start, "backquote", 1);
      case ",":
        return this.source[start + 1] === "@"
          ? this.readPrefix(start, "unquote-splicing", 2)
          : this.readPrefix(start, "unquote", 1);
      case "#":
        if (this.source[start + 1] === "'") return this.readPrefix(start, "function", 2);
        throw new ReadError("Invalid # syntax", start);
      case "?":
        return this.readCharacter(start);
      default:
        return this.readAtom(start);
    }
  }

  private skipBlanks(): boolean {
    while (this.position < this.source.length) {
      const char = this.source[this.position] as string;
      if (char === ";") this.readComment();
      else if (/\s/.test(char)) this.position += 1;
      else return true;
    }
    return false;
  }

  private readComment(): void {
    const start = this.position;
    const newline = this.source.indexOf("\n", start);
    const end = newline === -1 ? this.source.length : newline;
    this.comments.push({ text: this.source.slice(start, end), start, end });
    this.position = end;
  }

  private readPrefix(start: number, prefix: PrefixKind, length: number): SyntaxNode {
    this.position = start + length;
    if (!this.skipBlanks()) throw new EndOfInputError("Nothing after the prefix", start);
    const target = this.readForm();
    return { kind: "prefix", prefix, target, start, end: target.end };
  }

  private readList(start: number): SyntaxNode {
    this.position = start + 1;
    const children: SyntaxNode[] = [];
    for (;;) {
      this.expectMore(")", start);
      const char = this.source[this.position];
      if (char === ")") {
        this.position += 1;
        return { kind: "list", children, start, end: this.position };
      }
      if (char === "]") throw new ReadError("Unexpected ]", this.position);
      if (this.atDot()) return this.readDottedTail(start, children);
      children.push(this.readForm());
    }
  }

  private readDottedTail(start: number, children: SyntaxNode[]): SyntaxNode {
    const dot = this.position;
    if (children.length === 0) throw new ReadError("Nothing before .", dot);
    this.position += 1;
    this.expectMore(")", start);
    if (this.source[this.position] === ")") throw new ReadError("Nothing after .", dot);
    const dottedTail = this.readForm();
    this.expectMore(")", start);
    if (this.source[this.position] !== ")") {
      throw new ReadError("More than one form after .", this.position);
    }
    this.position += 1;
    return { kind: "list", children, dottedTail, start, end: this.position };
  }

  private readVector(start: number): SyntaxNode {
    this.position = start + 1;
    const children: SyntaxNode[] = [];
    for (;;) {
      this.expectMore("]", start);
      const char = this.source[this.position];
      if (char === "]") {
        this.position += 1;
        return { kind: "vector", children, start, end: this.position };
      }
      if (char === ")") throw new ReadError("Unexpected )", this.position);
      children.push(this.readForm());
    }
  }

  private expectMore(closer: ")" | "]", opener: number): void {
    if (!this.skipBlanks()) throw new MissingBracketError(closer, opener);
  }

  private atDot(): boolean {
    return this.source[this.position] === "." && isDelimiter(this.source[this.position + 1]);
  }

  private readString(start: number): SyntaxNode {
    let value = "";
    let index = start + 1;
    while (index < this.source.length) {
      const char = this.source[index] as string;
      if (char === '"') {
        this.position = index + 1;
        this.strings.push({ start, end: this.position });
        return { kind: "string", value, start, end: this.position };
      }
      if (char === "\\") {
        const escaped = this.source[index + 1];
        if (escaped === undefined) break;
        value += STRING_ESCAPES[escaped] ?? escaped;
        index += 2;
      } else {
        value += char;
        index += 1;
      }
    }
    throw new EndOfInputError("Unterminated string", start);
  }

  private readCharacter(start: number): SyntaxNode {
    const first = this.codePointAt(start + 1, start);
    let value = first.code;
    let end = start + 1 + first.length;
    if (first.code === 92) {
      const escaped = this.codePointAt(end, start);
      value = CHARACTER_ESCAPES[String.fromCodePoint(escaped.code)] ?? escaped.code;
      end += escaped.length;
    }
    if (!isDelimiter(this.source[end])) throw new ReadError("Invalid character literal", start);
    this.position = end;
    return { kind: "number", value, start, end };
  }

  private codePointAt(index: number, literalStart: number): { code: number; length: number } {
    const code = this.source.codePointAt(index);
    if (code === undefined) throw new EndOfInputError("Missing character after ?", literalStart);
    return { code, length: code > 0xffff ? 2 : 1 };
  }

  private readAtom(start: number): SyntaxNode {
    let name = "";
    let escaped = false;
    let index = start;
    while (!isDelimiter(this.source[index])) {
      if (this.source[index] === "\\") {
        const next = this.source[index + 1];
        if (next === undefined) throw new EndOfInputError("Backslash at end of input", index);
        name += next;
        escaped = true;
        index += 2;
      } else {
        name += this.source[index];
        index += 1;
      }
    }
    this.position = index;
    if (name === "." && !escaped) throw new ReadError("Unexpected .", start);
    if (!escaped && looksLikeNumber(name)) {
      return { kind: "number", value: Number(name), start, end: index };
    }
    return { kind: "symbol", name, start, end: index };
  }
}

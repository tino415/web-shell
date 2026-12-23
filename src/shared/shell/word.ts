export type FrameKind =
  "single" | "ansi" | "double" | "backtick" | "command" | "parameter" | "group" | "escape";

export interface OpenFrame {
  kind: FrameKind;
  contentStart: number;
}

export type WordPart =
  | { kind: "literal"; value: string }
  | { kind: "expansion"; raw: string }
  | { kind: "pattern"; raw: string };

export interface ScannedWord {
  end: number;
  parts: WordPart[];
  unclosed: OpenFrame[];
  trailingVariableStart: number | null;
}

export function scanWord(src: string, start: number): ScannedWord {
  const scanner = new WordScanner(src, start);
  scanner.scanUnquoted();
  return scanner.result();
}

export function isAssignmentWord(text: string): boolean {
  return assignmentPrefix.test(text);
}

export function assignmentValueOffset(text: string): number | null {
  return assignmentPrefix.exec(text)?.[0].length ?? null;
}

const metacharacters = new Set([" ", "\t", "\n", "|", "&", ";", "(", ")", "<", ">"]);
const assignmentPrefix = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;
const arrayAssignmentOpening = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=$/;
const extglobOperators = "@!+*?";
const variableName = /[A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-]/y;
const bracketPattern = /\[[^\s|&;()<>]*\]/y;
const braceExpansion = /\{[^\s|&;()<>{}]*(,|\.\.)[^\s|&;()<>{}]*\}/y;

interface Skip {
  end: number;
  unclosed: OpenFrame[];
}

class WordScanner {
  private readonly parts: WordPart[] = [];
  private readonly unclosed: OpenFrame[] = [];
  private trailingVariableStart: number | null = null;
  private i: number;

  constructor(
    private readonly src: string,
    private readonly start: number,
  ) {
    this.i = start;
  }

  result(): ScannedWord {
    return {
      end: this.i,
      parts: this.parts,
      unclosed: this.unclosed,
      trailingVariableStart: this.trailingVariableStart,
    };
  }

  scanUnquoted(): void {
    while (this.i < this.src.length) {
      const c = this.src[this.i]!;
      if (this.atProcessSubstitution(c)) {
        this.skipped("expansion", skipParenthesised(this.src, this.i + 2, "command"));
      } else if (c === "(" && this.atGroup()) {
        this.skipped("pattern", skipParenthesised(this.src, this.i + 1, "group"));
      } else if (metacharacters.has(c)) {
        return;
      } else if (c === "\\") this.unquotedEscape();
      else if (c === "'") this.singleQuoted();
      else if (c === '"') this.doubleQuoted(this.i + 1);
      else if (c === "$") this.dollar("unquoted");
      else if (c === "`") this.skipped("expansion", skipBacktick(this.src, this.i + 1));
      else if (this.atPattern(c)) this.pattern(c);
      else this.literalAndAdvance(c);
    }
  }

  private unquotedEscape(): void {
    const escaped = this.src[this.i + 1];
    if (escaped === undefined) {
      this.unclosed.push({ kind: "escape", contentStart: this.i + 1 });
      this.i += 1;
      return;
    }
    if (escaped !== "\n") this.literal(escaped);
    this.i += 2;
  }

  private singleQuoted(): void {
    const contentStart = this.i + 1;
    const close = this.src.indexOf("'", contentStart);
    if (close === -1) {
      this.literal(this.src.slice(contentStart));
      this.unclosed.push({ kind: "single", contentStart });
      this.i = this.src.length;
      return;
    }
    this.literal(this.src.slice(contentStart, close));
    this.i = close + 1;
  }

  private doubleQuoted(contentStart: number): void {
    const framesBefore = this.unclosed.length;
    this.literal("");
    this.i = contentStart;
    while (this.i < this.src.length) {
      const c = this.src[this.i]!;
      if (c === '"') {
        this.i++;
        return;
      }
      if (c === "\\") this.doubleQuotedEscape();
      else if (c === "$") this.dollar("double");
      else if (c === "`") this.skipped("expansion", skipBacktick(this.src, this.i + 1));
      else this.literalAndAdvance(c);
    }
    this.unclosed.splice(framesBefore, 0, { kind: "double", contentStart });
  }

  private doubleQuotedEscape(): void {
    const escaped = this.src[this.i + 1];
    if (escaped === undefined) {
      this.i += 1;
      return;
    }
    if (escaped === "\n") {
      this.i += 2;
      return;
    }
    this.literal('$`"\\'.includes(escaped) ? escaped : "\\" + escaped);
    this.i += 2;
  }

  private dollar(context: "unquoted" | "double"): void {
    const at = this.i;
    const next = this.src[at + 1];
    if (next === "(")
      return this.skipped("expansion", skipParenthesised(this.src, at + 2, "command"));
    if (next === "{") return this.parameter(at);
    if (next === "'" && context === "unquoted") return this.ansiQuoted(at + 2);
    if (next === '"' && context === "unquoted") return this.doubleQuoted(at + 2);
    if (next === undefined) {
      this.trailingVariableStart = at;
      return this.literalAndAdvance("$");
    }
    const name = matchAt(variableName, this.src, at + 1);
    if (name === null) return this.literalAndAdvance("$");
    this.parts.push({ kind: "expansion", raw: this.src.slice(at, name) });
    this.i = name;
    if (name === this.src.length && /[A-Za-z_]/.test(next)) this.trailingVariableStart = at;
  }

  private parameter(at: number): void {
    const skip = skipParameter(this.src, at + 2);
    const typedName = this.src.slice(at + 2, skip.end);
    if (skip.unclosed.length === 1 && /^[A-Za-z0-9_]*$/.test(typedName)) {
      this.trailingVariableStart = at;
    }
    this.skipped("expansion", skip);
  }

  private ansiQuoted(contentStart: number): void {
    const decoded = decodeAnsiC(this.src, contentStart);
    this.literal(decoded.value);
    this.i = decoded.end;
    if (!decoded.closed) this.unclosed.push({ kind: "ansi", contentStart });
  }

  private atProcessSubstitution(c: string): boolean {
    return this.i === this.start && (c === "<" || c === ">") && this.src[this.i + 1] === "(";
  }

  private atGroup(): boolean {
    const previous = this.src[this.i - 1];
    const afterExtglobOperator =
      this.i > this.start && previous !== undefined && extglobOperators.includes(previous);
    return afterExtglobOperator || arrayAssignmentOpening.test(this.src.slice(this.start, this.i));
  }

  private atPattern(c: string): boolean {
    if (c === "*" || c === "?") return true;
    if (c === "~") return this.i === this.start;
    if (c === "[") return matchAt(bracketPattern, this.src, this.i) !== null;
    if (c === "{") return matchAt(braceExpansion, this.src, this.i) !== null;
    return false;
  }

  private pattern(c: string): void {
    this.parts.push({ kind: "pattern", raw: c });
    this.i++;
  }

  private skipped(kind: "expansion" | "pattern", skip: Skip): void {
    this.parts.push({ kind, raw: this.src.slice(this.i, skip.end) });
    this.unclosed.push(...skip.unclosed);
    this.i = skip.end;
  }

  private literalAndAdvance(c: string): void {
    this.literal(c);
    this.i++;
  }

  private literal(text: string): void {
    const last = this.parts.at(-1);
    if (last?.kind === "literal") last.value += text;
    else this.parts.push({ kind: "literal", value: text });
  }
}

function skipParenthesised(src: string, contentStart: number, kind: "command" | "group"): Skip {
  let depth = 1;
  let i = contentStart;
  while (i < src.length) {
    const nested = skipNested(src, i);
    if (nested !== null) {
      if (nested.unclosed.length > 0) return enclosedIn(kind, contentStart, nested);
      i = nested.end;
      continue;
    }
    const c = src[i];
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (c === "(") depth++;
    if (c === ")") depth--;
    i++;
    if (depth === 0) return { end: i, unclosed: [] };
  }
  return { end: src.length, unclosed: [{ kind, contentStart }] };
}

function skipNested(src: string, i: number): Skip | null {
  const c = src[i];
  const next = src[i + 1];
  if (c === "'") return skipSingle(src, i + 1);
  if (c === '"') return skipDouble(src, i + 1);
  if (c === "`") return skipBacktick(src, i + 1);
  if (c === "$" && next === "(") return skipParenthesised(src, i + 2, "command");
  if (c === "$" && next === "{") return skipParameter(src, i + 2);
  if (c === "$" && next === "'") return skipAnsi(src, i + 2);
  return null;
}

function skipSingle(src: string, contentStart: number): Skip {
  const close = src.indexOf("'", contentStart);
  if (close === -1) return { end: src.length, unclosed: [{ kind: "single", contentStart }] };
  return { end: close + 1, unclosed: [] };
}

function skipAnsi(src: string, contentStart: number): Skip {
  const decoded = decodeAnsiC(src, contentStart);
  return { end: decoded.end, unclosed: decoded.closed ? [] : [{ kind: "ansi", contentStart }] };
}

function skipDouble(src: string, contentStart: number): Skip {
  let i = contentStart;
  while (i < src.length) {
    const c = src[i];
    if (c === '"') return { end: i + 1, unclosed: [] };
    if (c === "\\") {
      i += 2;
      continue;
    }
    const opensNested = c === "`" || (c === "$" && (src[i + 1] === "(" || src[i + 1] === "{"));
    const nested = opensNested ? skipNested(src, i) : null;
    if (nested === null) {
      i++;
      continue;
    }
    if (nested.unclosed.length > 0) return enclosedIn("double", contentStart, nested);
    i = nested.end;
  }
  return { end: src.length, unclosed: [{ kind: "double", contentStart }] };
}

function skipParameter(src: string, contentStart: number): Skip {
  let i = contentStart;
  while (i < src.length) {
    const nested = skipNested(src, i);
    if (nested !== null) {
      if (nested.unclosed.length > 0) return enclosedIn("parameter", contentStart, nested);
      i = nested.end;
      continue;
    }
    const c = src[i];
    if (c === "}") return { end: i + 1, unclosed: [] };
    i += c === "\\" ? 2 : 1;
  }
  return { end: src.length, unclosed: [{ kind: "parameter", contentStart }] };
}

function skipBacktick(src: string, contentStart: number): Skip {
  let i = contentStart;
  while (i < src.length) {
    const c = src[i];
    if (c === "`") return { end: i + 1, unclosed: [] };
    i += c === "\\" ? 2 : 1;
  }
  return { end: src.length, unclosed: [{ kind: "backtick", contentStart }] };
}

function enclosedIn(kind: FrameKind, contentStart: number, nested: Skip): Skip {
  return { end: nested.end, unclosed: [{ kind, contentStart }, ...nested.unclosed] };
}

function decodeAnsiC(
  src: string,
  contentStart: number,
): { value: string; end: number; closed: boolean } {
  let value = "";
  let i = contentStart;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "'") return { value, end: i + 1, closed: true };
    if (c === "\\") {
      const escape = decodeAnsiEscape(src, i + 1);
      value += escape.value;
      i = escape.end;
    } else {
      value += c;
      i++;
    }
  }
  return { value, end: src.length, closed: false };
}

const simpleAnsiEscapes: Record<string, string> = {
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
const numericAnsiEscape =
  /([0-7]{1,3})|x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|U([0-9a-fA-F]{1,8})|c([\s\S])/y;

function decodeAnsiEscape(src: string, at: number): { value: string; end: number } {
  const c = src[at];
  if (c === undefined) return { value: "", end: at };
  const simple = simpleAnsiEscapes[c];
  if (simple !== undefined) return { value: simple, end: at + 1 };
  numericAnsiEscape.lastIndex = at;
  const match = numericAnsiEscape.exec(src);
  if (match === null) return { value: "\\" + c, end: at + 1 };
  const [text, octal, hex, unicode, longUnicode, control] = match;
  const end = at + text.length;
  if (octal !== undefined) return { value: String.fromCharCode(parseInt(octal, 8) & 0xff), end };
  if (hex !== undefined) return { value: String.fromCharCode(parseInt(hex, 16)), end };
  const codePoint = parseInt(unicode ?? longUnicode ?? "", 16);
  if (!Number.isNaN(codePoint) && codePoint <= 0x10ffff) {
    return { value: String.fromCodePoint(codePoint), end };
  }
  if (control !== undefined)
    return { value: String.fromCharCode(control.charCodeAt(0) & 0x1f), end };
  return { value: "\\" + text, end };
}

export function matchAt(pattern: RegExp, src: string, at: number): number | null {
  pattern.lastIndex = at;
  return pattern.exec(src) === null ? null : pattern.lastIndex;
}

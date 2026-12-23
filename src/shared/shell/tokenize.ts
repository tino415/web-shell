import { unquoteWord } from "./quote";
import { matchAt, scanWord } from "./word";

export type TokenKind =
  "word" | "assignment" | "operator" | "redirect" | "comment" | "heredoc-body";

export interface Span {
  start: number;
  end: number;
}

export interface Token extends Span {
  kind: TokenKind;
  text: string;
}

export interface Tokenized {
  tokens: Token[];
  unfinished: boolean;
}

export function tokenize(src: string, from = 0): Tokenized {
  return new Tokenizer(src, from).run();
}

export function redirectTakesTarget(operator: string): boolean {
  return !/[<>]&(\d+-?|-)$/.test(operator);
}

export function isHeredocOperator(operator: string): boolean {
  return /^\d*<<-?$/.test(operator);
}

const redirectOperator = /\d*(<<<|<<-|<<|<>|<&|>&|>>|>\||<|>)|&>>|&>/y;
const duplicatedDescriptor = /\d+-?|-/y;
const controlOperator = /\|\||\|&|\||&&|;;&|;;|;&|;|&|\(|\)/y;

interface Heredoc {
  delimiter: string;
  stripsTabs: boolean;
}

class Tokenizer {
  private readonly tokens: Token[] = [];
  private readonly pendingHeredocs: Heredoc[] = [];
  private delimiterAwaitedFor: { stripsTabs: boolean } | null = null;
  private unfinished = false;
  private i: number;

  constructor(
    private readonly src: string,
    from: number,
  ) {
    this.i = from;
  }

  run(): Tokenized {
    while (this.i < this.src.length) this.next();
    const heredocOpen = this.pendingHeredocs.length > 0 || this.delimiterAwaitedFor !== null;
    return { tokens: this.tokens, unfinished: this.unfinished || heredocOpen };
  }

  private next(): void {
    const c = this.src[this.i]!;
    if (c === " " || c === "\t") {
      this.i++;
    } else if (this.src.startsWith("\\\n", this.i)) {
      this.i += 2;
      if (this.i === this.src.length) this.unfinished = true;
    } else if (c === "\n") {
      this.delimiterAwaitedFor = null;
      this.push("operator", this.i + 1);
      this.readHeredocBodies();
    } else if (c === "#") {
      this.push("comment", indexOrEnd(this.src, "\n", this.i));
    } else {
      this.operatorOrWord();
    }
  }

  private operatorOrWord(): void {
    const redirectEnd = this.matchRedirect();
    if (redirectEnd !== null) {
      const redirect = this.push("redirect", redirectEnd);
      if (isHeredocOperator(redirect.text)) {
        this.delimiterAwaitedFor = { stripsTabs: redirect.text.endsWith("-") };
      }
      return;
    }
    const operatorEnd = matchAt(controlOperator, this.src, this.i);
    if (operatorEnd !== null) {
      this.delimiterAwaitedFor = null;
      this.push("operator", operatorEnd);
      return;
    }
    const word = scanWord(this.src, this.i);
    if (word.unclosed.length > 0) this.unfinished = true;
    const token = this.push("word", Math.max(word.end, this.i + 1));
    if (this.delimiterAwaitedFor !== null) {
      this.pendingHeredocs.push({
        delimiter: unquoteWord(token.text),
        ...this.delimiterAwaitedFor,
      });
      this.delimiterAwaitedFor = null;
    }
  }

  private matchRedirect(): number | null {
    const startsProcessSubstitution =
      (this.src[this.i] === "<" || this.src[this.i] === ">") && this.src[this.i + 1] === "(";
    if (startsProcessSubstitution) return null;
    const end = matchAt(redirectOperator, this.src, this.i);
    if (end === null || !this.src.slice(this.i, end).endsWith("&")) return end;
    return matchAt(duplicatedDescriptor, this.src, end) ?? end;
  }

  private readHeredocBodies(): void {
    const heredocs = this.pendingHeredocs.splice(0);
    for (const [index, heredoc] of heredocs.entries()) {
      if (this.i >= this.src.length) {
        this.unfinished = true;
        return;
      }
      const delimiterLineEnd = this.findDelimiterLineEnd(heredoc);
      if (delimiterLineEnd === null) this.unfinished = true;
      const bodyEnd = delimiterLineEnd ?? this.src.length;
      if (bodyEnd > this.i) this.push("heredoc-body", bodyEnd);
      const anotherBodyFollows = index < heredocs.length - 1;
      if (anotherBodyFollows && this.src[this.i] === "\n") this.i++;
    }
  }

  private findDelimiterLineEnd(heredoc: Heredoc): number | null {
    let lineStart = this.i;
    for (;;) {
      const lineEnd = indexOrEnd(this.src, "\n", lineStart);
      const line = this.src.slice(lineStart, lineEnd);
      const comparable = heredoc.stripsTabs ? line.replace(/^\t+/, "") : line;
      if (comparable === heredoc.delimiter) return lineEnd;
      if (lineEnd >= this.src.length) return null;
      lineStart = lineEnd + 1;
    }
  }

  private push(kind: TokenKind, end: number): Token {
    const token = { kind, start: this.i, end, text: this.src.slice(this.i, end) };
    this.tokens.push(token);
    this.i = end;
    return token;
  }
}

function indexOrEnd(src: string, needle: string, from: number): number {
  const index = src.indexOf(needle, from);
  return index === -1 ? src.length : index;
}

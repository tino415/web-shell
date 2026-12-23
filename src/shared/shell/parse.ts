import {
  isHeredocOperator,
  redirectTakesTarget,
  tokenize,
  type Span,
  type Token,
} from "./tokenize";
import { isAssignmentWord } from "./word";

export interface Redirect {
  operator: Token;
  target: Token | null;
}

export interface SimpleCommand extends Span {
  assignments: Token[];
  words: Token[];
  redirects: Redirect[];
}

export interface ParsedLine {
  tokens: Token[];
  commands: SimpleCommand[];
  structured: boolean;
  unfinished: boolean;
}

export function parseLine(line: string): ParsedLine {
  const { tokens, unfinished } = tokenize(line);
  return parseTokens(tokens, line.length, unfinished);
}

export function parseTokens(
  tokens: readonly Token[],
  lineLength: number,
  unfinishedWhenTokenized: boolean,
): ParsedLine {
  const parser = new Parser(lineLength);
  tokens.forEach((token, index) => parser.accept(token, tokens[index + 1]));
  return parser.finish(unfinishedWhenTokenized);
}

const keywordsBeforeCommand = new Set([
  "if",
  "then",
  "else",
  "elif",
  "while",
  "until",
  "do",
  "!",
  "{",
]);
const keywordsClosingCompound = new Set(["fi", "done", "esac", "}"]);
const keywordsOpeningCompound = new Set(["case", "for", "select", "function", "[[", "coproc"]);
const caseClauseTerminators = new Set([";;", ";&", ";;&"]);
const operatorsAwaitingCommand = new Set(["|", "|&", "&&", "||"]);

interface CommandDraft {
  first: Token | null;
  last: Token | null;
  assignments: Token[];
  words: Token[];
  redirects: Redirect[];
}

class Parser {
  private readonly tokens: Token[] = [];
  private readonly commands: SimpleCommand[] = [];
  private structured = true;
  private draft = emptyDraft();
  private redirectAwaitingTarget: Redirect | null = null;
  private openSubshells = 0;
  private lastSignificant: Token | null = null;

  constructor(private readonly lineLength: number) {}

  accept(token: Token, next: Token | undefined): void {
    if (token.kind === "comment") {
      this.tokens.push(token);
      return;
    }
    if (token.kind === "heredoc-body") {
      this.structured = false;
      this.tokens.push(token);
      return;
    }
    if (token.kind === "operator") this.operator(token, next);
    else if (token.kind === "redirect") this.redirect(token);
    else this.word(token);
    if (token.text !== "\n") this.lastSignificant = token;
  }

  finish(unfinishedWhenTokenized: boolean): ParsedLine {
    this.finishCommand();
    const endsAwaitingCommand =
      this.lastSignificant?.kind === "operator" &&
      operatorsAwaitingCommand.has(this.lastSignificant.text);
    return {
      tokens: this.tokens,
      commands: this.commands,
      structured: this.structured,
      unfinished:
        unfinishedWhenTokenized ||
        endsAwaitingCommand ||
        this.redirectAwaitingTarget !== null ||
        this.openSubshells > 0,
    };
  }

  private operator(token: Token, next: Token | undefined): void {
    this.redirectAwaitingTarget = null;
    if (token.text === "(") this.openSubshell(token, next);
    if (token.text === ")") this.closeSubshell();
    if (caseClauseTerminators.has(token.text)) this.structured = false;
    this.finishCommand();
    this.tokens.push(token);
  }

  private openSubshell(token: Token, next: Token | undefined): void {
    const startsArithmetic = next?.text === "(" && next.start === token.end;
    if (this.draft.first !== null || startsArithmetic) this.structured = false;
    this.openSubshells++;
  }

  private closeSubshell(): void {
    if (this.openSubshells === 0) this.structured = false;
    else this.openSubshells--;
  }

  private redirect(token: Token): void {
    const redirect: Redirect = { operator: token, target: null };
    this.draft.redirects.push(redirect);
    this.redirectAwaitingTarget = redirectTakesTarget(token.text) ? redirect : null;
    if (isHeredocOperator(token.text)) this.structured = false;
    this.extendDraft(token);
  }

  private word(token: Token): void {
    if (this.redirectAwaitingTarget !== null) {
      this.redirectAwaitingTarget.target = token;
      this.redirectAwaitingTarget = null;
      this.extendDraft(token);
      return;
    }
    if (this.draft.words.length === 0) this.wordInCommandPosition(token);
    else this.addWord(token);
  }

  private wordInCommandPosition(token: Token): void {
    if (isAssignmentWord(token.text)) {
      const assignment: Token = { ...token, kind: "assignment" };
      if (assignment.text.includes("=(")) this.structured = false;
      this.draft.assignments.push(assignment);
      this.extendDraft(assignment);
      return;
    }
    const mayStillBeTyped = token.end >= this.lineLength && this.structured;
    if (!mayStillBeTyped && isKeyword(token.text)) {
      this.structured = false;
      if (!keywordsOpeningCompound.has(token.text)) {
        this.finishCommand();
        this.tokens.push(token);
        return;
      }
    }
    this.addWord(token);
  }

  private addWord(token: Token): void {
    this.draft.words.push(token);
    this.extendDraft(token);
  }

  private extendDraft(token: Token): void {
    this.draft.first ??= token;
    this.draft.last = token;
    this.tokens.push(token);
  }

  private finishCommand(): void {
    const { first, last, assignments, words, redirects } = this.draft;
    if (first !== null && last !== null) {
      this.commands.push({ start: first.start, end: last.end, assignments, words, redirects });
    }
    this.draft = emptyDraft();
  }
}

function isKeyword(text: string): boolean {
  return (
    keywordsBeforeCommand.has(text) ||
    keywordsClosingCompound.has(text) ||
    keywordsOpeningCompound.has(text)
  );
}

function emptyDraft(): CommandDraft {
  return { first: null, last: null, assignments: [], words: [], redirects: [] };
}

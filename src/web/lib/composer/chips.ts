import type { CandidateKind } from "../../../shared/completion";
import { unquoteWord, type ParsedLine, type Token } from "../../../shared/shell";

export type ChipRole =
  CandidateKind | "argument" | "assignment" | "operator" | "redirect" | "comment";

export interface Chip {
  token: Token;
  role: ChipRole;
}

export const chipRoleNames: Record<ChipRole, string> = {
  command: "command",
  subcommand: "subcommand",
  flag: "flag",
  directory: "directory",
  file: "file",
  variable: "variable",
  host: "host",
  value: "value",
  argument: "argument",
  assignment: "assignment",
  operator: "operator",
  redirect: "redirect",
  comment: "comment",
};

export class KindMemory {
  readonly #kinds = new Map<string, CandidateKind>();

  remember(path: readonly string[], kind: CandidateKind): void {
    this.#kinds.set(keyOf(path), kind);
  }

  recall(path: readonly string[]): CandidateKind | undefined {
    return this.#kinds.get(keyOf(path));
  }
}

export function chipsOf(parsed: ParsedLine, memory: KindMemory): Chip[] {
  const roleByStart = new Map<number, ChipRole>();
  for (const command of parsed.commands) {
    const path = command.words.map((word) => unquoteWord(word.text));
    command.words.forEach((word, index) => {
      roleByStart.set(word.start, wordRole(word.text, path.slice(0, index + 1), memory));
    });
    for (const { operator, target } of command.redirects) {
      roleByStart.set(operator.start, "redirect");
      if (target !== null) roleByStart.set(target.start, targetRole(target.text));
    }
  }
  return parsed.tokens.map((token) => ({
    token,
    role: roleByStart.get(token.start) ?? roleOfLoneToken(token),
  }));
}

export function wordPathAt(parsed: ParsedLine, start: number): string[] | null {
  for (const command of parsed.commands) {
    const index = command.words.findIndex((word) => word.start === start);
    if (index >= 0) return command.words.slice(0, index + 1).map((word) => unquoteWord(word.text));
  }
  return null;
}

export function caretIndex(chips: readonly Chip[], cursor: number): number {
  return chips.filter((chip) => chip.token.end <= cursor).length;
}

export function indexOfChipBeingBuilt(chips: readonly Chip[], cursor: number): number {
  return chips.findIndex(
    (chip) => chip.token.end === cursor && chip.token.start < cursor && isWordLike(chip.role),
  );
}

export function isWordLike(role: ChipRole): boolean {
  return role !== "operator" && role !== "redirect" && role !== "comment";
}

function wordRole(text: string, path: readonly string[], memory: KindMemory): ChipRole {
  if (path.length === 1) return "command";
  if (text.startsWith("-") && text !== "-" && text !== "--") return "flag";
  if (/^\$(?!['"])/.test(text)) return "variable";
  const remembered = memory.recall(path);
  if (remembered !== undefined) return remembered;
  if (text.endsWith("/")) return "directory";
  return "argument";
}

function targetRole(text: string): ChipRole {
  return text.endsWith("/") ? "directory" : "file";
}

function roleOfLoneToken(token: Token): ChipRole {
  switch (token.kind) {
    case "operator":
      return "operator";
    case "redirect":
      return "redirect";
    case "comment":
      return "comment";
    case "assignment":
      return "assignment";
    default:
      return "argument";
  }
}

function keyOf(path: readonly string[]): string {
  return path.join("\u0000");
}

import { isDelimiter, type Span, type SyntaxNode, type SyntaxTree } from "../lisp";
import type { TextPatch } from "../text/contract";
import { nodesWithin } from "./nodes";

export function lineStart(source: string, position: number): number {
  return source.lastIndexOf("\n", position - 1) + 1;
}

export function columnOf(source: string, position: number): number {
  return position - lineStart(source, position);
}

export function startsLine(source: string, position: number): boolean {
  return /^[ \t]*$/.test(source.slice(lineStart(source, position), position));
}

export function isOneLine(source: string, span: Span): boolean {
  return !source.slice(span.start, span.end).includes("\n");
}

export function indentation(column: number): string {
  return " ".repeat(column);
}

export function lineNumberAt(source: string, position: number): number {
  return source.slice(0, position).split("\n").length;
}

export function afterTrailingComment(tree: SyntaxTree, position: number): number {
  const comment = tree.comments.find(
    (candidate) =>
      candidate.start >= position && /^[ \t]*$/.test(tree.source.slice(position, candidate.start)),
  );
  return comment ? comment.end : position;
}

export function removal(tree: SyntaxTree, span: Span): TextPatch {
  const { from, to } = removalRange(tree, span);
  const wouldJoin = !isDelimiter(tree.source[from - 1]) && !isDelimiter(tree.source[to]);
  return { from, to, insert: wouldJoin ? " " : "" };
}

function removalRange(tree: SyntaxTree, span: Span): { from: number; to: number } {
  const source = tree.source;
  const to = startsLine(source, span.start) ? afterTrailingComment(tree, span.end) : span.end;
  const from = whitespaceStartBefore(source, span.start);
  if (from === 0) return { from, to: whitespaceEndAfter(source, to) };
  const commentBefore = tree.comments.find(({ start, end }) => start < from && from <= end);
  if (commentBefore) return { from: source.indexOf("\n", from) + 1, to };
  return { from, to };
}

function whitespaceStartBefore(source: string, position: number): number {
  let from = position;
  while (from > 0 && /\s/.test(source[from - 1] ?? "")) from -= 1;
  return from;
}

export function whitespaceEndAfter(source: string, position: number): number {
  let to = position;
  while (to < source.length && /\s/.test(source[to] ?? "")) to += 1;
  return to;
}

export function reindent(source: string, node: SyntaxNode, extraColumns: number): string {
  const strings = nodesWithin(node).filter(({ kind }) => kind === "string");
  return source.slice(node.start, node.end).replaceAll("\n", (newline, offset: number) => {
    const position = node.start + offset;
    const isInAString = strings.some(({ start, end }) => start < position && position < end);
    return isInAString ? newline : newline + indentation(extraColumns);
  });
}

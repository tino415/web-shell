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
  return withoutJoining(tree.source, removalRange(tree, span));
}

export function removalOfAll(tree: SyntaxTree, spans: readonly Span[]): TextPatch[] {
  const ranges = spans.map((span) => removalRange(tree, span)).sort((a, b) => a.from - b.from);
  return joined(ranges)
    .map(({ from, to }) => ({ from, to: from === 0 ? whitespaceEndAfter(tree.source, to) : to }))
    .map((range) => withoutJoining(tree.source, range));
}

interface Range {
  from: number;
  to: number;
}

function joined(sorted: readonly Range[]): Range[] {
  return sorted.reduce<Range[]>((ranges, range) => {
    const last = ranges.at(-1);
    if (!last || range.from > last.to) return [...ranges, range];
    return [...ranges.slice(0, -1), { from: last.from, to: Math.max(last.to, range.to) }];
  }, []);
}

function withoutJoining(source: string, { from, to }: Range): TextPatch {
  const wouldJoin = !isDelimiter(source[from - 1]) && !isDelimiter(source[to]);
  return { from, to, insert: wouldJoin ? " " : "" };
}

function removalRange(tree: SyntaxTree, span: Span): Range {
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

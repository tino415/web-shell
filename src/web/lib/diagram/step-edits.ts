import { formatForm, type Span, type SyntaxNode, type SyntaxTree } from "../lisp";
import type { TextPatch } from "../text/contract";
import { isDefinitionForm } from "./definitions";
import type { Body, Step } from "./diagram";
import { insertion } from "./patches";
import {
  afterTrailingComment,
  columnOf,
  indentation,
  isOneLine,
  lineStart,
  reindent,
  removal,
  startsLine,
} from "./text-layout";

export const EMPTY_WHEN = "(when t)";
export const EMPTY_IF = "(if t nil)";

const MAX_WIDTH = 80;

export function insertStep(
  tree: SyntaxTree,
  body: Body,
  index: number,
  formText: string,
): TextPatch[] {
  if (body.limit !== undefined && body.steps.length >= body.limit) {
    throw new Error(`This part holds ${body.limit} step`);
  }
  const position = body.first + Math.max(0, Math.min(index, body.steps.length));
  const missing = body.container ? Math.max(0, position - body.elements.length) : 0;
  const previous = body.elements[position - missing - 1];
  const next = position < body.end ? body.elements[position] : undefined;
  const column = bodyColumn(tree.source, body);
  const form = "nil ".repeat(missing) + formatForm(formText, column);
  if (next && body.steps.length === 0) return [{ from: next.start, to: next.end, insert: form }];
  if (!previous) return [insertion(next?.start ?? tree.source.length, `${form}\n\n`)];
  if (fitsInline(tree.source, body, previous, form)) {
    return [insertion(previous.end, ` ${form}`)];
  }
  const separator = body.container ? "\n" : "\n\n";
  return [insertAfter(tree, previous, next, form, column, separator)];
}

export function insertAfter(
  tree: SyntaxTree,
  previous: SyntaxNode,
  next: SyntaxNode | undefined,
  text: string,
  column: number,
  separator = "\n",
): TextPatch {
  const newLine = `${separator}${indentation(column)}`;
  if (next && !startsLine(tree.source, next.start)) {
    const isBlankBetween = tree.source.slice(previous.end, next.start).trim() === "";
    const to = isBlankBetween ? next.start : previous.end;
    return { from: previous.end, to, insert: `${newLine}${text}${newLine}` };
  }
  return insertion(afterTrailingComment(tree, previous.end), `${newLine}${text}`);
}

function bodyColumn(source: string, body: Body): number {
  const onItsLine = body.steps.find((step) => startsLine(source, step.start));
  if (onItsLine) return columnOf(source, onItsLine.start);
  return body.container ? columnOf(source, body.container.start) + 2 : 0;
}

function fitsInline(source: string, body: Body, previous: SyntaxNode, form: string): boolean {
  if (!body.container || !isOneLine(source, body.container) || form.includes("\n")) return false;
  if (isDefinitionForm(body.container) && body.steps.length === 0) return false;
  const lineEnd = source.indexOf("\n", body.container.end);
  const lineLength = (lineEnd === -1 ? source.length : lineEnd) - lineStart(source, previous.end);
  return lineLength + form.length + 1 <= MAX_WIDTH;
}

export function deleteStep(tree: SyntaxTree, step: Step): TextPatch[] {
  const { elements, end } = step.place;
  const nextPartMovesUp = end < elements.length;
  return nextPartMovesUp ? [emptied(step)] : [removal(tree, step)];
}

export function emptied({ start, end }: Span): TextPatch {
  return { from: start, to: end, insert: "nil" };
}

export function canMove(step: Step, direction: -1 | 1): boolean {
  const target = step.place.index + direction;
  return target >= step.place.first && target < step.place.end;
}

export function moveStep(tree: SyntaxTree, step: Step, direction: -1 | 1): TextPatch[] {
  if (!canMove(step, direction)) return [];
  const other = step.place.elements[step.place.index + direction] as SyntaxNode;
  const textOf = (node: SyntaxNode) => tree.source.slice(node.start, node.end);
  const [first, second] = direction === -1 ? [other, step.node] : [step.node, other];
  return [
    { from: first.start, to: first.end, insert: textOf(second) },
    { from: second.start, to: second.end, insert: textOf(first) },
  ];
}

export function movedStepStart(tree: SyntaxTree, step: Step, direction: -1 | 1): number {
  const other = step.place.elements[step.place.index + direction] as SyntaxNode;
  if (direction === -1) return other.start;
  return other.start + (other.end - other.start) - (step.end - step.start);
}

export function wrapInWhen(tree: SyntaxTree, step: Step, condition = "t"): TextPatch[] {
  const column = columnOf(tree.source, step.start);
  const inner = reindent(tree.source, step.node, 2);
  return [
    {
      from: step.start,
      to: step.end,
      insert: `(when ${condition}\n${indentation(column + 2)}${inner})`,
    },
  ];
}

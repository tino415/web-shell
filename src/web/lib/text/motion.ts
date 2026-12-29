import {
  CharCategory,
  EditorSelection,
  findClusterBreak,
  type EditorState,
} from "@codemirror/state";
import type { SelectionRange } from "@codemirror/state";

export const linesPerPage = 20;

export function charForward(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  if (pos === line.to) return Math.min(pos + 1, state.doc.length);
  return line.from + findClusterBreak(line.text, pos - line.from, true);
}

export function charBackward(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  if (pos === line.from) return Math.max(pos - 1, 0);
  return line.from + findClusterBreak(line.text, pos - line.from, false);
}

export function wordForward(state: EditorState, pos: number): number {
  const end = state.doc.length;
  let at = pos;
  while (at < end && !isWordAt(state, at)) at += 1;
  while (at < end && isWordAt(state, at)) at += 1;
  return at;
}

export function wordBackward(state: EditorState, pos: number): number {
  let at = pos;
  while (at > 0 && !isWordAt(state, at - 1)) at -= 1;
  while (at > 0 && isWordAt(state, at - 1)) at -= 1;
  return at;
}

export function lineStart(state: EditorState, pos: number): number {
  return state.doc.lineAt(pos).from;
}

export function lineEnd(state: EditorState, pos: number): number {
  return state.doc.lineAt(pos).to;
}

export function lineVertically(
  state: EditorState,
  range: SelectionRange,
  lines: number,
): SelectionRange {
  const line = state.doc.lineAt(range.head);
  const column = range.goalColumn ?? range.head - line.from;
  const targetNumber = Math.min(Math.max(line.number + lines, 1), state.doc.lines);
  const target = state.doc.line(targetNumber);
  const head = Math.min(target.from + column, target.to);
  return EditorSelection.cursor(head, 0, undefined, column);
}

function isWordAt(state: EditorState, pos: number): boolean {
  const character = state.doc.sliceString(pos, pos + 1);
  return state.charCategorizer(pos)(character) === CharCategory.Word;
}

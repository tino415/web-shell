import {
  indentSelection,
  insertNewline,
  insertNewlineAndIndent,
  insertTab,
  redo,
  splitLine,
  toggleComment,
  transposeChars,
  undo,
} from "@codemirror/commands";
import { getIndentation, language, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { charBackward, charForward } from "./motion";
import type { TextBuffer } from "./text-buffer.svelte";
import { userError } from "./target";

export function deleteChar(text: TextBuffer): void {
  const point = text.point;
  const to = charForward(text.state, point);
  if (to === point) throw userError("End of buffer");
  text.replace(point, to, "");
}

export function deleteBackwardChar(text: TextBuffer): void {
  if (deleteActiveRegion(text)) return;
  const point = text.point;
  const from = charBackward(text.state, point);
  if (from === point) throw userError("Beginning of buffer");
  text.replace(from, point, "");
}

export function deleteForwardChar(text: TextBuffer): void {
  if (deleteActiveRegion(text)) return;
  deleteChar(text);
}

export function setMarkCommand(text: TextBuffer): string {
  text.setMark();
  return "Mark set";
}

export function exchangePointAndMark(text: TextBuffer): void {
  if (!text.exchangePointAndMark()) throw userError("No mark set in this buffer");
}

export function markWholeBuffer(text: TextBuffer): void {
  text.deactivateMark();
  text.moveTo(0);
  text.setMark(text.state.doc.length);
}

export function openLine(text: TextBuffer): void {
  text.runCommand(splitLine);
}

export function transposeCharacters(text: TextBuffer): void {
  text.runCommand(transposeChars);
}

export function undoChange(text: TextBuffer): void {
  if (!text.runCommand(undo)) throw userError("No further undo information");
}

export function redoChange(text: TextBuffer): void {
  if (!text.runCommand(redo)) throw userError("No further redo information");
}

export function commentDwim(text: TextBuffer): void {
  if (!text.runCommand(toggleComment)) throw userError("No comment syntax is defined");
}

export function indentForTabCommand(text: TextBuffer): void {
  text.runCommand(languageIndentsTheSelection(text.state) ? indentSelection : insertTab);
}

function languageIndentsTheSelection(state: EditorState): boolean {
  if (state.facet(language) === null) return false;
  const parsedTo = syntaxTree(state).length;
  return startsOfSelectedLines(state).some(
    (start) => start > parsedTo || getIndentation(state, start) !== null,
  );
}

function startsOfSelectedLines({ doc, selection }: EditorState): number[] {
  const first = doc.lineAt(selection.main.from).number;
  const last = doc.lineAt(selection.main.to).number;
  return Array.from({ length: last - first + 1 }, (_, index) => doc.line(first + index).from);
}

export function newline(text: TextBuffer): void {
  text.runCommand(isBesideCarriageReturn(text) ? insertNewline : insertNewlineAndIndent);
}

function isBesideCarriageReturn({ state, point }: TextBuffer): boolean {
  const line = state.doc.lineAt(point);
  const blanksWithCarriageReturn = /^\s*\r/;
  return (
    blanksWithCarriageReturn.test(line.text) ||
    blanksWithCarriageReturn.test(line.text.slice(point - line.from))
  );
}

export function insertText(text: TextBuffer, inserted: string): void {
  text.insertAtPoint(inserted);
}

function deleteActiveRegion(text: TextBuffer): boolean {
  const region = text.region;
  if (!text.markActive || !region || region.from === region.to) return false;
  text.replace(region.from, region.to, "");
  return true;
}

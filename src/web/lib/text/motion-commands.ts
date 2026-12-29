import { cursorPageDown, cursorPageUp, selectPageDown, selectPageUp } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import {
  charBackward,
  charForward,
  lineEnd,
  lineStart,
  lineVertically,
  linesPerPage,
  wordBackward,
  wordForward,
} from "./motion";
import type { TextBuffer } from "./text-buffer.svelte";
import { userError } from "./target";

export function forwardChar(text: TextBuffer): void {
  text.moveTo(charForward(text.state, text.point));
}

export function backwardChar(text: TextBuffer): void {
  text.moveTo(charBackward(text.state, text.point));
}

export function forwardWord(text: TextBuffer): void {
  text.moveTo(wordForward(text.state, text.point));
}

export function backwardWord(text: TextBuffer): void {
  text.moveTo(wordBackward(text.state, text.point));
}

export function nextLine(text: TextBuffer): void {
  moveLines(text, 1);
}

export function previousLine(text: TextBuffer): void {
  moveLines(text, -1);
}

export function moveBeginningOfLine(text: TextBuffer): void {
  const view = text.editorView;
  const range = text.state.selection.main;
  text.moveTo(view ? view.moveToLineBoundary(range, false) : lineStart(text.state, range.head));
}

export function moveEndOfLine(text: TextBuffer): void {
  const view = text.editorView;
  const range = text.state.selection.main;
  text.moveTo(view ? view.moveToLineBoundary(range, true) : lineEnd(text.state, range.head));
}

export function beginningOfBuffer(text: TextBuffer): void {
  text.moveTo(0);
}

export function endOfBuffer(text: TextBuffer): void {
  text.moveTo(text.state.doc.length);
}

export function scrollUpCommand(text: TextBuffer): void {
  scrollPage(text, "down");
}

export function scrollDownCommand(text: TextBuffer): void {
  scrollPage(text, "up");
}

export function recenter(text: TextBuffer): void {
  text.editorView?.dispatch({ effects: EditorView.scrollIntoView(text.point, { y: "center" }) });
}

export function gotoLine(text: TextBuffer, line: number): void {
  if (!Number.isInteger(line)) throw userError("A line number is a whole number");
  const lines = text.state.doc.lines;
  text.moveTo(text.state.doc.line(Math.min(Math.max(line, 1), lines)).from);
}

function moveLines(text: TextBuffer, lines: number): void {
  const view = text.editorView;
  const range = text.state.selection.main;
  if (view) {
    text.moveTo(view.moveVertically(range, lines > 0));
  } else {
    text.moveTo(lineVertically(text.state, range, lines));
  }
}

function scrollPage(text: TextBuffer, direction: "up" | "down"): void {
  const view = text.editorView;
  if (!view) {
    moveLines(text, direction === "down" ? linesPerPage : -linesPerPage);
    return;
  }
  const extendedFrom = text.markActive ? text.mark : undefined;
  const extending = extendedFrom !== undefined;
  if (direction === "down") (extending ? selectPageDown : cursorPageDown)(view);
  else (extending ? selectPageUp : cursorPageUp)(view);
  if (extending && !text.markActive) text.setMark(extendedFrom);
}

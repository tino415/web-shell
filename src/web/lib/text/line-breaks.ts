import { EditorState, Text, type Extension } from "@codemirror/state";

export type LineBreaks = "unix" | "windows" | "mixed";

export interface FileText {
  doc: Text;
  lineBreaks: LineBreaks;
}

export function parseFileText(text: string): FileText {
  const lineBreaks = lineBreaksOf(text);
  const lines = text.split(lineBreaks === "windows" ? "\r\n" : "\n");
  return { doc: Text.of(lines), lineBreaks };
}

export function printFileText({ doc, lineBreaks }: FileText): string {
  return doc.sliceString(0, undefined, lineBreaks === "windows" ? "\r\n" : "\n");
}

export function isSameFileText(one: FileText, other: FileText): boolean {
  if (one.lineBreaks === other.lineBreaks) return one.doc.eq(other.doc);
  return printFileText(one) === printFileText(other);
}

export function lineSeparatorFor(lineBreaks: LineBreaks): Extension {
  return lineBreaks === "mixed" ? EditorState.lineSeparator.of("\n") : [];
}

function lineBreaksOf(text: string): LineBreaks {
  const [first = "\n", ...others] = new Set(text.match(/\r\n?|\n/g));
  if (others.length > 0 || first === "\r") return "mixed";
  return first === "\r\n" ? "windows" : "unix";
}

import type { Editor } from "../kernel/contract";
import type { NativeFunction, Parameter } from "../lisp/contract";
import type { LispValue } from "../lisp/values";
import { matchesIn } from "./search";
import { currentTextTarget, requireWritable, userError, type TextTarget } from "./target";

type BufferFunction = Omit<NativeFunction, "run"> & {
  run: (target: TextTarget, ...args: LispValue[]) => unknown;
};

export function defineBufferFunctions(editor: Editor): void {
  for (const definition of bufferFunctions) {
    editor.lisp.defineFunction({
      ...definition,
      run: (...args) => definition.run(currentTextTarget(editor), ...args),
    });
  }
}

const position = (name: string, optional = false): Parameter => ({
  name,
  kind: "number",
  optional,
});

export const bufferFunctions: readonly BufferFunction[] = [
  {
    name: "point",
    doc: "Return the position of the point, the first position being 1.",
    parameters: [],
    run: ({ text }) => toLisp(text.point),
  },
  {
    name: "point-min",
    doc: "Return the first position of the buffer.",
    parameters: [],
    run: () => 1,
  },
  {
    name: "point-max",
    doc: "Return the position after the last character of the buffer.",
    parameters: [],
    run: ({ text }) => toLisp(text.state.doc.length),
  },
  {
    name: "goto-char",
    doc: "Move the point to POSITION and return it.",
    parameters: [position("position")],
    run: ({ text }, target) => {
      text.moveTo(fromLisp(text.state.doc.length, target));
      return toLisp(text.point);
    },
  },
  {
    name: "mark",
    doc: "Return the position of the mark, or nil when it is not set.",
    parameters: [],
    run: ({ text }) => (text.mark === undefined ? null : toLisp(text.mark)),
  },
  {
    name: "region-beginning",
    doc: "Return the start of the region.",
    parameters: [],
    run: ({ text }) => toLisp(regionOf(text).from),
  },
  {
    name: "region-end",
    doc: "Return the end of the region.",
    parameters: [],
    run: ({ text }) => toLisp(regionOf(text).to),
  },
  {
    name: "buffer-string",
    doc: "Return the whole text of the buffer.",
    parameters: [],
    run: ({ text }) => text.text(),
  },
  {
    name: "buffer-substring",
    doc: "Return the text between START and END.",
    parameters: [position("start"), position("end")],
    run: ({ text }, start, end) => {
      const [from, to] = rangeOf(text.state.doc.length, start, end);
      return text.slice(from, to);
    },
  },
  {
    name: "insert",
    doc: "Insert the strings at the point and move the point after them.",
    parameters: [{ name: "strings", kind: "string", rest: true }],
    run: (target, ...strings) => {
      requireWritable(target);
      target.text.insertAtPoint(strings.map(asString).join(""));
      return null;
    },
  },
  {
    name: "delete-region",
    doc: "Delete the text between START and END.",
    parameters: [position("start"), position("end")],
    run: (target, start, end) => {
      requireWritable(target);
      const [from, to] = rangeOf(target.text.state.doc.length, start, end);
      target.text.replace(from, to, "");
      return null;
    },
  },
  {
    name: "line-number-at-pos",
    doc: "Return the line number at POSITION, or at the point.",
    parameters: [position("position", true)],
    run: ({ text }, at) => {
      const pos =
        at === null || at === undefined ? text.point : fromLisp(text.state.doc.length, at);
      return text.state.doc.lineAt(pos).number;
    },
  },
  {
    name: "current-column",
    doc: "Return the column of the point, the first column being 0.",
    parameters: [],
    run: ({ text }) => text.point - text.state.doc.lineAt(text.point).from,
  },
  {
    name: "search-forward",
    doc: "Search for STRING after the point; move after the match and return that position, or nil.",
    parameters: [{ name: "string", kind: "string" }],
    run: ({ text }, query) => {
      const match = matchesIn(text.state, asString(query), text.point, text.state.doc.length)[0];
      if (!match) return null;
      text.moveTo(match.to);
      return toLisp(match.to);
    },
  },
];

function regionOf(text: TextTarget["text"]) {
  const region = text.region;
  if (!region) throw userError("The mark is not set now, so there is no region");
  return region;
}

function toLisp(position: number): number {
  return position + 1;
}

function fromLisp(length: number, value: LispValue): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw userError("A position is a whole number");
  }
  return Math.min(Math.max(value - 1, 0), length);
}

function rangeOf(length: number, start: LispValue, end: LispValue): [number, number] {
  const a = fromLisp(length, start);
  const b = fromLisp(length, end);
  return [Math.min(a, b), Math.max(a, b)];
}

function asString(value: LispValue): string {
  if (typeof value !== "string") throw userError("Expected a string");
  return value;
}

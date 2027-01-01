import { describe, expect, it } from "vitest";
import { readSource, type FunctionDescription } from "../../lisp";
import { spanKey, type DiagramItem, type Step } from "../diagram";
import { projectTree } from "../projection";
import { treeRows, type TreeRow } from "./tree-rows";

const PROGRAM = `(defcommand test-here ((name string "Name: "))
  "Greet someone."
  (message (concat "hi " (upcase name)))
  (if (string= name "")
      (ding)
    (message "ok")))
`;

function itemsOf(
  source: string,
  describe: (name: string) => FunctionDescription | undefined = () => undefined,
): DiagramItem[] {
  return projectTree(readSource(source), describe).items;
}

function summary(rows: TreeRow[]): [string, number, string][] {
  return rows.map((row) => [row.kind, row.depth, row.text]);
}

function stepRow(rows: TreeRow[], head: string): Step {
  const row = rows.find((each) => each.kind === "step" && each.step.head === head);
  if (row?.kind !== "step") throw new Error(`no step ${head}`);
  return row.step;
}

const SPECIAL_FORM: FunctionDescription = {
  name: "defvar",
  kind: "special-form",
  doc: "",
  parameters: [],
  native: true,
};

describe("the rows of the tree", () => {
  it("lists a whole definition as an outline", () => {
    expect(summary(treeRows(itemsOf(PROGRAM), {}))).toEqual([
      ["definition", 0, "defcommand test-here"],
      ["doc", 1, '"Greet someone."'],
      ["parameter", 1, "name string"],
      ["step", 1, "message"],
      ["slot", 2, "concat"],
      ["slot", 3, '"hi "'],
      ["slot", 3, "upcase"],
      ["slot", 4, "name"],
      ["step", 1, "if"],
      ["slot", 2, "condition = string="],
      ["slot", 3, "name"],
      ["slot", 3, '""'],
      ["step", 2, "ding"],
      ["section", 2, "otherwise"],
      ["step", 3, "message"],
      ["slot", 4, '"ok"'],
      ["add", 3, "Add step to otherwise"],
      ["add", 1, "Add step to test-here"],
    ]);
  });

  it("starts with every row open", () => {
    const rows = treeRows(itemsOf(PROGRAM), {});
    expect(rows.filter((row) => row.fold?.folded)).toEqual([]);
    expect(rows.filter((row) => row.fold).map((row) => row.text)).toEqual([
      "defcommand test-here",
      "message",
      "concat",
      "upcase",
      "if",
      "condition = string=",
      "otherwise",
      "message",
    ]);
  });

  it("hides exactly the descendants of a folded step", () => {
    const items = itemsOf(PROGRAM);
    const step = stepRow(treeRows(items, {}), "if");
    const rows = treeRows(items, { [spanKey(step)]: true });
    expect(summary(rows)).toEqual([
      ["definition", 0, "defcommand test-here"],
      ["doc", 1, '"Greet someone."'],
      ["parameter", 1, "name string"],
      ["step", 1, "message"],
      ["slot", 2, "concat"],
      ["slot", 3, '"hi "'],
      ["slot", 3, "upcase"],
      ["slot", 4, "name"],
      ["step", 1, "if"],
      ["add", 1, "Add step to test-here"],
    ]);
    expect(rows.find((row) => row.text === "if")?.fold?.folded).toBe(true);
  });

  it("hangs the steps of an unlabelled section directly under its step", () => {
    const rows = treeRows(itemsOf("(defun f ()\n  (progn (a) (b)))"), {});
    expect(summary(rows)).toEqual([
      ["definition", 0, "defun f"],
      ["step", 1, "progn"],
      ["step", 2, "a"],
      ["step", 2, "b"],
      ["add", 2, "Add step to progn"],
      ["add", 1, "Add step to f"],
    ]);
  });

  it("hangs the slots and steps of a when directly under its step", () => {
    const rows = treeRows(itemsOf("(defun f ()\n  (when ready (go)))"), {});
    expect(summary(rows)).toEqual([
      ["definition", 0, "defun f"],
      ["step", 1, "when"],
      ["slot", 2, "condition = ready"],
      ["step", 2, "go"],
      ["add", 2, "Add step to when"],
      ["add", 1, "Add step to f"],
    ]);
  });

  it("gives the raw rows of a form the cards cannot draw", () => {
    const items = itemsOf('(defvar counter (list 1 "a"))', (name) =>
      name === "defvar" ? SPECIAL_FORM : undefined,
    );
    expect(summary(treeRows(items, {}))).toEqual([
      ["step", 0, "defvar"],
      ["raw", 1, "counter"],
      ["raw", 1, "list"],
      ["raw", 2, "1"],
      ["raw", 2, '"a"'],
    ]);
  });

  it("offers no add row in a body at its limit", () => {
    expect(summary(treeRows(itemsOf("(defun f (x)\n  (if x (a)))"), {}))).toEqual([
      ["definition", 0, "defun f"],
      ["parameter", 1, "x"],
      ["step", 1, "if"],
      ["slot", 2, "condition = x"],
      ["step", 2, "a"],
      ["section", 2, "otherwise"],
      ["add", 3, "Add step to otherwise"],
      ["add", 1, "Add step to f"],
    ]);
    expect(summary(treeRows(itemsOf("(defun f (x)\n  (if x))"), {})).slice(3, 6)).toEqual([
      ["slot", 2, "condition = x"],
      ["add", 2, "Add step to if"],
      ["section", 2, "otherwise"],
    ]);
  });

  it("ends the raw rows of a dotted list with its tail", () => {
    const items = itemsOf("(defvar pairs '((a . b) (1 . (2 3))))", (name) =>
      name === "defvar" ? SPECIAL_FORM : undefined,
    );
    expect(summary(treeRows(items, {}))).toEqual([
      ["step", 0, "defvar"],
      ["raw", 1, "pairs"],
      ["raw", 1, "'((a . b) (1 . (2 3)))"],
    ]);
    const quoted = itemsOf("(defvar pairs ((a . b) (1 . (2 3))))", (name) =>
      name === "defvar" ? SPECIAL_FORM : undefined,
    );
    expect(summary(treeRows(quoted, {}))).toEqual([
      ["step", 0, "defvar"],
      ["raw", 1, "pairs"],
      ["raw", 1, "( )"],
      ["raw", 2, "a"],
      ["raw", 3, ". b"],
      ["raw", 2, "( )"],
      ["raw", 3, "1"],
      ["raw", 3, ". ( )"],
      ["raw", 4, "2"],
      ["raw", 4, "3"],
    ]);
  });

  it("puts a call with no arguments in parentheses, apart from a symbol", () => {
    const rows = treeRows(itemsOf("(defun f ()\n  (setq x (point))\n  (setq y point))"), {});
    expect(rows.filter((row) => row.kind === "slot").map((row) => row.text)).toEqual([
      "x = (point)",
      "y = point",
    ]);
    const raw = itemsOf("(defvar here (point))", (name) =>
      name === "defvar" ? SPECIAL_FORM : undefined,
    );
    expect(summary(treeRows(raw, {}))).toEqual([
      ["step", 0, "defvar"],
      ["raw", 1, "here"],
      ["raw", 1, "(point)"],
    ]);
  });
});

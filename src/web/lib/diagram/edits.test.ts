import { describe, expect, it } from "vitest";
import { readSource, type SyntaxTree } from "../lisp";
import type { TextPatch } from "../text/contract";
import {
  addDefinition,
  addParameter,
  newCommandText,
  removeParameter,
  renameDefinition,
  setDoc,
  setOption,
} from "./definition-edits";
import type { Definition, Diagram, Step } from "./diagram";
import { applyPatches } from "./patches";
import { projectTree } from "./projection";
import { addSlot, removeSlot, replaceSlot } from "./slot-edits";
import { deleteStep, insertStep, moveStep, wrapInWhen } from "./step-edits";

const PROGRAM = `(defcommand test-here ()
  "Save, then run the tests."
  :label "Test"
  (save-buffer) ; first save
  ;; then run
  (let ((root (project-root (buffer-file))))
    (terminal-run (concat "cd " root " && pnpm test"))))
`;

function diagramOf(source: string): { tree: SyntaxTree; diagram: Diagram } {
  const tree = readSource(source);
  return { tree, diagram: projectTree(tree, () => undefined) };
}

function definition(source: string): { tree: SyntaxTree; definition: Definition } {
  const { tree, diagram } = diagramOf(source);
  return { tree, definition: diagram.definitions[0] as Definition };
}

function edit(
  source: string,
  change: (tree: SyntaxTree, definition: Definition) => TextPatch[],
): string {
  const found = definition(source);
  return applyPatches(source, change(found.tree, found.definition));
}

function step(definition: Definition, index: number): Step {
  return definition.body.steps[index] as Step;
}

describe("the step edits", () => {
  it("inserts a step with the indentation of its siblings", () => {
    const result = edit(PROGRAM, (tree, found) =>
      insertStep(tree, found.body, 1, '(message   "hi")'),
    );
    expect(result).toBe(`(defcommand test-here ()
  "Save, then run the tests."
  :label "Test"
  (save-buffer) ; first save
  (message "hi")
  ;; then run
  (let ((root (project-root (buffer-file))))
    (terminal-run (concat "cd " root " && pnpm test"))))
`);
  });

  it("inserts at the end of an inner body", () => {
    const result = edit(PROGRAM, (tree, found) => {
      const body = step(found, 1).sections[0]?.body;
      if (!body) throw new Error("no body");
      return insertStep(tree, body, 1, "(message root)");
    });
    expect(result).toContain(`    (terminal-run (concat "cd " root " && pnpm test"))
    (message root)))`);
  });

  it("inserts into an empty body on a new line", () => {
    expect(
      edit('(defcommand go ()\n  "Go.")', (tree, found) =>
        insertStep(tree, found.body, 0, "(save-buffer)"),
      ),
    ).toBe('(defcommand go ()\n  "Go."\n  (save-buffer))');
  });

  it("keeps a short form on one line", () => {
    const { tree, diagram } = diagramOf("(when ready (go))");
    const item = diagram.items[0];
    if (item?.type !== "step") throw new Error("no step");
    const body = item.step.sections[0]?.body;
    if (!body) throw new Error("no body");
    expect(applyPatches(tree.source, insertStep(tree, body, 1, "(stop)"))).toBe(
      "(when ready (go) (stop))",
    );
  });

  it("deletes a step with its own comment and keeps the others", () => {
    expect(edit(PROGRAM, (tree, found) => deleteStep(tree, step(found, 0))))
      .toBe(`(defcommand test-here ()
  "Save, then run the tests."
  :label "Test"
  ;; then run
  (let ((root (project-root (buffer-file))))
    (terminal-run (concat "cd " root " && pnpm test"))))
`);
  });

  it("deletes the last step and keeps the closing parentheses", () => {
    expect(edit(PROGRAM, (tree, found) => deleteStep(tree, step(found, 1)))).toBe(
      `(defcommand test-here ()
  "Save, then run the tests."
  :label "Test"
  (save-buffer) ; first save
  ;; then run)
`.replace(";; then run)", ";; then run\n)"),
    );
  });

  it("moves a step up and down among its siblings", () => {
    const up = edit(PROGRAM, (tree, found) => moveStep(tree, step(found, 1), -1));
    expect(up).toContain(`  (let ((root (project-root (buffer-file))))
    (terminal-run (concat "cd " root " && pnpm test"))) ; first save
  ;; then run
  (save-buffer))`);
    expect(edit(PROGRAM, (tree, found) => moveStep(tree, step(found, 1), 1))).toBe(PROGRAM);
    expect(edit(up, (tree, found) => moveStep(tree, step(found, 0), 1))).toBe(PROGRAM);
  });

  it("wraps a step in when", () => {
    expect(edit(PROGRAM, (tree, found) => wrapInWhen(tree, step(found, 1)))).toContain(`  (when t
    (let ((root (project-root (buffer-file))))
      (terminal-run (concat "cd " root " && pnpm test")))))`);
  });

  it("shows an edit in a fresh projection", () => {
    const changed = edit(PROGRAM, (tree, found) =>
      insertStep(tree, found.body, 2, '(message "done")'),
    );
    const again = definition(changed).definition;
    expect(again.body.steps.map((each) => each.head)).toEqual(["save-buffer", "let", "message"]);
  });
});

describe("the slot edits", () => {
  const source = '(message "a" b) ; say it';

  function call(): { tree: SyntaxTree; step: Step } {
    const { tree, diagram } = diagramOf(source);
    const item = diagram.items[0];
    if (item?.type !== "step") throw new Error("no step");
    return { tree, step: item.step };
  }

  it("replaces a slot's text", () => {
    const { tree, step: found } = call();
    expect(applyPatches(source, replaceSlot(tree, found.slots[1]!, "42"))).toBe(
      '(message "a" 42) ; say it',
    );
  });

  it("adds and removes a slot", () => {
    const { tree, step: found } = call();
    expect(applyPatches(source, addSlot(tree, found, "c"))).toBe('(message "a" b c) ; say it');
    expect(applyPatches(source, removeSlot(tree, found.slots[0]!))).toBe("(message b) ; say it");
  });
});

describe("the definition edits", () => {
  it("adds a new command at the end", () => {
    const { tree } = diagramOf(PROGRAM);
    expect(applyPatches(PROGRAM, addDefinition(tree, newCommandText("greet", 'Say "hi"')))).toBe(
      `${PROGRAM}\n(defcommand greet ()\n  :label "Say \\"hi\\"")\n`,
    );
    const empty = readSource("");
    expect(applyPatches("", addDefinition(empty, "(defun f ())"))).toBe("(defun f ())\n");
  });

  it("renames a definition and sets its doc", () => {
    const renamed = edit(PROGRAM, (tree, found) => renameDefinition(tree, found, "test-all"));
    expect(renamed.startsWith("(defcommand test-all ()")).toBe(true);
    expect(edit(PROGRAM, (tree, found) => setDoc(tree, found, 'Say "hi".'))).toContain(
      '  "Say \\"hi\\"."\n',
    );
    expect(edit("(defun f (x) (* x 2))", (tree, found) => setDoc(tree, found, "Double."))).toBe(
      '(defun f (x)\n  "Double."\n  (* x 2))',
    );
  });

  it("sets the label and category", () => {
    expect(edit(PROGRAM, (tree, found) => setOption(tree, found, "label", "Run tests"))).toContain(
      ':label "Run tests"\n',
    );
    expect(edit(PROGRAM, (tree, found) => setOption(tree, found, "category", "Project"))).toContain(
      ':label "Test"\n  :category "Project"\n  (save-buffer)',
    );
    expect(edit(PROGRAM, (tree, found) => setOption(tree, found, "label", ""))).toContain(
      '"Save, then run the tests."\n  (save-buffer)',
    );
  });

  it("adds and removes parameters of a defcommand", () => {
    const added = edit(PROGRAM, (tree, found) =>
      addParameter(tree, found, { name: "name", kind: "string", prompt: "Name: " }),
    );
    expect(added.startsWith('(defcommand test-here ((name string "Name: "))')).toBe(true);
    const two = edit(added, (tree, found) =>
      addParameter(tree, found, { name: "dir", kind: "directory" }),
    );
    expect(two.startsWith('(defcommand test-here ((name string "Name: ") (dir directory))')).toBe(
      true,
    );
    const found = definition(two);
    expect(
      applyPatches(
        two,
        removeParameter(found.tree, found.definition, found.definition.parameters[0]!),
      ).startsWith("(defcommand test-here ((dir directory))"),
    ).toBe(true);
    expect(
      applyPatches(
        two,
        removeParameter(found.tree, found.definition, found.definition.parameters[1]!),
      ).startsWith('(defcommand test-here ((name string "Name: "))'),
    ).toBe(true);
  });
});

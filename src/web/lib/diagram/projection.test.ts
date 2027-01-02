import { describe, expect, it } from "vitest";
import { createInterpreter, readSource, type FunctionDescription } from "../lisp";
import type { Definition, Step } from "./diagram";
import { projectSource } from "./project-source";
import { projectTree } from "./projection";

const PROGRAM = `(defcommand rename-here ((new-name string "New name: ") (target file))
  "Rename the file under the cursor."
  :label "Rename" :category "Files"
  ;; keep the old name for the message
  (let ((old (buffer-file)))
    (when (file-exists-p old)
      (rename-file old new-name)
      (message "Renamed %s" old))))

(message "loaded")`;

function project(
  source: string,
  describe: (name: string) => FunctionDescription | undefined = () => undefined,
) {
  return projectTree(readSource(source), describe);
}

function firstDefinition(source: string): Definition {
  const definition = project(source).definitions[0];
  if (!definition) throw new Error("no definition");
  return definition;
}

function onlyStep(
  source: string,
  describe?: (name: string) => FunctionDescription | undefined,
): Step {
  const item = project(source, describe).items[0];
  if (item?.type !== "step") throw new Error("not a step");
  return item.step;
}

describe("the projection", () => {
  it("draws a defcommand with a let and a when", () => {
    const diagram = project(PROGRAM);
    expect(diagram.items.map((item) => item.type)).toEqual(["definition", "step"]);
    const definition = diagram.definitions[0] as Definition;
    expect(definition.head).toBe("defcommand");
    expect(definition.name.text).toBe("rename-here");
    expect(definition.doc?.text).toBe("Rename the file under the cursor.");
    expect(definition.button?.text).toBe("Rename");
    expect(definition.category?.text).toBe("Files");
    expect(definition.parameters.map(({ name, kind, prompt }) => ({ name, kind, prompt }))).toEqual(
      [
        { name: "new-name", kind: "string", prompt: "New name: " },
        { name: "target", kind: "file", prompt: undefined },
      ],
    );
    const [letStep] = definition.body.steps as [Step];
    expect(letStep.type).toBe("block");
    expect(letStep.slots.map((slot) => [slot.label, slot.text, slot.type])).toEqual([
      ["old", "(buffer-file)", "call"],
    ]);
    const [whenStep] = letStep.sections[0]?.body.steps as [Step];
    expect(whenStep.type).toBe("branch");
    expect(whenStep.sections[0]?.slots[0]?.text).toBe("(file-exists-p old)");
    expect(whenStep.sections[0]?.body.steps.map((step) => step.head)).toEqual([
      "rename-file",
      "message",
    ]);
    expect(letStep.text.startsWith("(let ((old")).toBe(true);
    expect(PROGRAM.slice(letStep.start, letStep.end)).toBe(letStep.text);
  });

  it("projects each kind of step", () => {
    expect(
      onlyStep("(if (ready) (go) (wait) (again))").sections.map((section) => [
        section.label,
        section.slots.map((slot) => slot.text),
        section.body.steps.map((step) => step.text),
        section.body.limit,
      ]),
    ).toEqual([
      ["if", ["(ready)"], ["(go)"], 1],
      ["otherwise", [], ["(wait)", "(again)"], undefined],
    ]);
    expect(
      onlyStep("(cond ((a) (b)) (t (c)))").sections.map((section) => section.slots[0]?.text),
    ).toEqual(["(a)", "t"]);
    expect(onlyStep("(unless x (y))").type).toBe("branch");
    const loop = onlyStep("(dolist (item items) (print item))");
    expect(loop.type).toBe("loop");
    expect(loop.slots.map((slot) => [slot.label, slot.text])).toEqual([
      ["each", "item"],
      ["in", "items"],
    ]);
    expect(onlyStep("(while (more) (next))").slots[0]?.text).toBe("(more)");
    expect(onlyStep("(dotimes (i 3) (tick))").type).toBe("loop");
    const set = onlyStep('(setq a 1 b "two")');
    expect(set.type).toBe("set");
    expect(set.slots.map((slot) => [slot.label, slot.text, slot.type])).toEqual([
      ["a", "1", "number"],
      ["b", '"two"', "string"],
    ]);
    expect(onlyStep("(progn (a) (b))").sections[0]?.body.steps).toHaveLength(2);
    expect(onlyStep("(ignore-errors (a))").type).toBe("block");
    expect(
      onlyStep("(unwind-protect (a) (b) (c))").sections.map((s) => s.body.steps.length),
    ).toEqual([1, 2]);
    const handled = onlyStep('(condition-case err (risky) (error (message "no")))');
    expect(handled.sections.map((section) => section.label)).toEqual(["try", "error"]);
    expect(onlyStep("42").type).toBe("text");
    expect(onlyStep("(call 'sym #'fn [1] other)").slots.map((slot) => slot.type)).toEqual([
      "quoted",
      "quoted",
      "other",
      "symbol",
    ]);
  });

  it("names the parameter each argument fills when the function is known", () => {
    const interpreter = createInterpreter();
    interpreter.defineFunction({
      name: "copy-to",
      doc: "Copy.",
      interactive: true,
      parameters: [
        { name: "source", kind: "file" },
        { name: "times", kind: "number", optional: true },
        { name: "tags", kind: "string", rest: true },
      ],
      run: () => null,
    });
    const step = onlyStep('(copy-to "/a" 2 "x" "y")', (name) => interpreter.describeFunction(name));
    expect(step.title).toBe("Copy to");
    expect(step.slots.map((slot) => [slot.parameter?.name, slot.parameter?.kind])).toEqual([
      ["source", "file"],
      ["times", "number"],
      ["tags", "string"],
      ["tags", "string"],
    ]);
  });

  it("uses a definition of the same text to describe its callers", () => {
    const diagram = project("(defun twice (x) (* x 2))\n(twice 4)");
    const item = diagram.items[1];
    expect(item?.type === "step" && item.step.slots[0]?.parameter?.name).toBe("x");
  });

  it("opens a slot holding a call as a step of its own", () => {
    const step = onlyStep('(message (concat "a" (upcase b)))');
    const inner = step.slots[0]?.call;
    expect(inner?.head).toBe("concat");
    expect(inner?.slots[1]?.call?.head).toBe("upcase");
  });

  it("keeps a part that does not read in its place, with its line", () => {
    const source = "(first)\n\n(defun f ()\n  (oops\n\n(last)";
    const { items } = projectSource(source, () => undefined).diagram;
    expect(items.map((item) => item.type)).toEqual(["step", "unreadable", "step"]);
    expect(items[1]).toMatchObject({
      part: {
        text: "(defun f ()\n  (oops",
        message: "Missing )",
        line: 4,
        closed: "(defun f ()\n  (oops))",
      },
    });
  });

  it("keeps a lone string of a defun as its body", () => {
    expect(firstDefinition('(defun hi () "hello")').doc).toBeUndefined();
    expect(firstDefinition('(defcommand hi ()\n  "Say hi.")').doc?.text).toBe("Say hi.");
  });
});

import { describe, expect, it } from "vitest";
import { readSource, readWhatReads, type SyntaxTree } from "../lisp";
import type { TextPatch } from "../text/contract";
import type { Body, Step } from "./diagram";
import { applyPatches } from "./patches";
import { projectTree } from "./projection";
import { canMove, deleteStep, insertStep, wrapInWhen } from "./step-edits";
import { bodiesOf, slotsOf } from "./walk";

const NOTHING_DESCRIBED = () => undefined;

function editing(source: string) {
  const tree = readSource(source);
  const bodies = bodiesOf(projectTree(tree, NOTHING_DESCRIBED));
  const steps = bodies.flatMap((body) => body.steps);
  return {
    add: (body: number) =>
      applied(source, (read) => insertStep(read, bodies[body] as Body, 0, "(beep)"), tree),
    remove: (text: string) => applied(source, (read) => deleteStep(read, named(steps, text)), tree),
    wrap: (text: string) => applied(source, (read) => wrapInWhen(read, named(steps, text)), tree),
  };
}

function applied(
  source: string,
  edit: (tree: SyntaxTree) => TextPatch[],
  tree: SyntaxTree,
): string {
  return applyPatches(source, edit(tree));
}

function named(steps: Step[], text: string): Step {
  return steps.find((step) => step.text === text)!;
}

describe("a step added to an empty part", () => {
  it.each([
    ["(if c)", 0, "(if c (beep))"],
    ["(if c)", 1, "(if c nil (beep))"],
    ["(unwind-protect)", 1, "(unwind-protect nil (beep))"],
    ["(let)", 0, "(let nil (beep))"],
    ["(while)", 0, "(while nil (beep))"],
  ])("stays inside %s", (source, body, after) => {
    expect(editing(`${source}\n(ding)\n`).add(body)).toBe(`${after}\n(ding)\n`);
  });
});

describe("a step deleted before a part with another meaning", () => {
  it.each([
    ["(if ready (run) (warn))", "(run)", "(if ready nil (warn))"],
    ["(unwind-protect (a) (b))", "(a)", "(unwind-protect nil (b))"],
    ["(condition-case e (a) (error (b)))", "(a)", "(condition-case e nil (error (b)))"],
  ])("leaves nil in its place in %s", (source, step, after) => {
    expect(editing(source).remove(step)).toBe(after);
  });

  it("goes without a trace where nothing follows", () => {
    expect(editing("(if ready (run))").remove("(run)")).toBe("(if ready)");
    expect(editing("(if ready (run) (warn))").remove("(warn)")).toBe("(if ready (run))");
  });
});

describe("a part of one step that holds only nil", () => {
  it.each([
    ['(if ready nil (message "no"))', 0, '(if ready (beep) (message "no"))'],
    ["(if ready nil)", 0, "(if ready (beep))"],
    ["(unwind-protect nil (b))", 0, "(unwind-protect (beep) (b))"],
    ["(condition-case e nil (error (b)))", 0, "(condition-case e (beep) (error (b)))"],
  ])("takes a step in the place of nil in %s", (source, body, after) => {
    expect(editing(source).add(body)).toBe(after);
  });

  it("keeps nil where the part holds any number of steps", () => {
    expect(editing("(if ready (run) nil)").add(1)).toBe("(if ready (run) (beep) nil)");
  });
});

describe("a step deleted below a comment that ends in a space", () => {
  it("leaves the closing bracket outside the comment", () => {
    expect(editing("(defun f ()\n  (a) ; note \n  (b))").remove("(b)")).toBe(
      "(defun f ()\n  (a) ; note \n)",
    );
  });
});

describe("a step wrapped in when", () => {
  it("keeps the lines of its strings", () => {
    expect(
      editing('(defun f ()\n  (say "one\ntwo"\n       \'("three\n" x)))').wrap(
        '(say "one\ntwo"\n       \'("three\n" x))',
      ),
    ).toBe('(defun f ()\n  (when t\n    (say "one\ntwo"\n         \'("three\n" x))))');
  });
});

describe("a step added before a part that does not read", () => {
  it("keeps that part", () => {
    const source = "(a)) (b)";
    const tree = readWhatReads(source);
    const body: Body = {
      container: undefined,
      elements: tree.forms,
      first: 0,
      end: tree.forms.length,
      steps: projectTree(tree, NOTHING_DESCRIBED).items.flatMap((item) =>
        item.type === "step" ? [item.step] : [],
      ),
    };
    expect(applyPatches(source, insertStep(tree, body, 1, "(beep)"))).toBe(
      "(a)\n\n(beep)\n\n) (b)",
    );
  });
});

describe("the value of a slot", () => {
  it.each([
    ["(setq x (f))", "(f)"],
    ["(when (ready) (go))", "(ready)"],
    ["(while (ready) (go))", "(ready)"],
    ["(cond ((ready) (go)))", "(ready)"],
    ["(dolist (each (list) nil) (go))", "(list)"],
    ["(let ((a (one)) b) (go))", "(one)"],
  ])("changes places with nothing in %s", (source, value) => {
    const call = callIn(source, value);
    expect([canMove(call, -1), canMove(call, 1)]).toEqual([false, false]);
  });

  it("changes places with another argument of its call", () => {
    const call = callIn("(say 1 (f) 2)", "(f)");
    expect([canMove(call, -1), canMove(call, 1)]).toEqual([true, true]);
  });

  function callIn(source: string, value: string): Step {
    const [item] = projectTree(readSource(source), NOTHING_DESCRIBED).items;
    if (item?.type !== "step") throw new Error("no step");
    return slotsOf(item.step).find((slot) => slot.text === value)!.call!;
  }
});

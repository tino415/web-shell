import { describe, expect, it } from "vitest";
import { readSource } from "../lisp";
import { addParameter, removeParameter, type NewParameter } from "./definition-edits";
import { definitionsOf } from "./definitions";
import { applyPatches } from "./patches";

describe("the parameters of a definition", () => {
  it.each([
    ["(defun f (a &rest words) a)", "(defun f (a b &rest words) a)"],
    ["(defun f (&optional a &rest words) a)", "(defun f (b &optional a &rest words) a)"],
  ])("take a new one before the optional ones and the rest in %s", (source, after) => {
    expect(withParameter(source, { name: "b", kind: "expression" })).toBe(after);
  });

  it.each([
    ["(defun f (a &rest words) a)", "words", "(defun f (a) a)"],
    ["(defun f (&optional a) a)", "a", "(defun f () a)"],
    ["(defun f (&optional a b) a)", "a", "(defun f (&optional b) a)"],
    ["(defun f (&optional a &rest b) a)", "a", "(defun f (&rest b) a)"],
  ])("leave no marker without a name in %s", (source, name, after) => {
    const { tree, definition } = read(source);
    const parameter = definition.parameters.find((each) => each.name === name)!;
    expect(applyPatches(source, removeParameter(tree, definition, parameter))).toBe(after);
  });

  it.each([
    [
      "(defcommand f ((dir directory) ; where to look\n               (text string)))",
      "text",
      "(defcommand f ((dir directory) ; where to look\n))",
    ],
    [
      "(defun f (a\n          ; about b\n          b) b)",
      "a",
      "(defun f (; about b\n          b) b)",
    ],
  ])("keep the comments around one that goes in %j", (source, name, after) => {
    const { tree, definition } = read(source);
    const parameter = definition.parameters.find((each) => each.name === name)!;
    expect(applyPatches(source, removeParameter(tree, definition, parameter))).toBe(after);
  });

  it("hold the choices of a choice", () => {
    expect(
      withParameter("(defcommand f ())", {
        name: "color",
        kind: "choice",
        prompt: "Color: ",
        choices: ["red", "dark blue"],
      }),
    ).toBe('(defcommand f ((color choice "Color: " "red" "dark blue")))');
  });
});

function withParameter(source: string, parameter: NewParameter): string {
  const { tree, definition } = read(source);
  return applyPatches(source, addParameter(tree, definition, parameter));
}

function read(source: string) {
  const tree = readSource(source);
  return { tree, definition: definitionsOf(tree, () => [])[0]! };
}

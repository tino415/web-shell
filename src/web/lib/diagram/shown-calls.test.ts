import { describe, expect, it } from "vitest";
import { readSource } from "../lisp";
import { spanKey, type Diagram, type Slot, type Step } from "./diagram";
import { projectTree } from "./projection";
import { stepsShownIn, type OpenedSlots } from "./shown-calls";
import type { DiagramStyle } from "./style";

const PROGRAM = `(defcommand deep ()
  (message (one (two (three (four "x")))))
  (save-buffer))`;

function diagram(source = PROGRAM): Diagram {
  return projectTree(readSource(source), () => undefined);
}

function callSlotNamed(head: string, slots: Slot[]): Slot {
  for (const slot of slots) {
    if (!slot.call) continue;
    if (slot.call.head === head) return slot;
    const inner = callSlotNamedOrNothing(head, slot.call.slots);
    if (inner) return inner;
  }
  throw new Error(`no call ${head}`);
}

function callSlotNamedOrNothing(head: string, slots: Slot[]): Slot | undefined {
  try {
    return callSlotNamed(head, slots);
  } catch {
    return undefined;
  }
}

function opening(...heads: string[]): OpenedSlots {
  const message = diagram().definitions[0]?.body.steps[0] as Step;
  return Object.fromEntries(
    heads.map((head) => [spanKey(callSlotNamed(head, message.slots)), true]),
  );
}

function heads(style: DiagramStyle, opened: OpenedSlots): string[] {
  return stepsShownIn(style, diagram(), opened, {}).map((step) => step.head);
}

const IN_A_SLOT = `(defun f ()
  (when ready
    (a))
  (setq x (ignore-errors (b) (c))))`;

function treeHeads(fold: (diagram: Diagram) => string[] = () => []): string[] {
  const shown = diagram(IN_A_SLOT);
  const folded = Object.fromEntries(fold(shown).map((key) => [key, true]));
  return stepsShownIn("tree", shown, {}, folded).map((step) => step.head);
}

function stepKey(shown: Diagram, index: number): string {
  return spanKey(shown.definitions[0]?.body.steps[index] as Step);
}

describe("the calls a style shows as steps of their own", () => {
  it("are, in the flow, the opened calls whose holders are opened too", () => {
    expect(heads("flow", opening("one"))).toEqual(["message", "one", "save-buffer"]);
    expect(heads("flow", opening("one", "two"))).toEqual(["message", "one", "two", "save-buffer"]);
    expect(heads("flow", opening("two"))).toEqual(["message", "save-buffer"]);
  });

  it("are, in the tree, the drawn step rows, whatever is opened", () => {
    expect(heads("tree", opening("one", "two"))).toEqual(["message", "save-buffer"]);
  });

  it("are, in the tree, the steps inside the section of a call in a slot", () => {
    expect(treeHeads()).toEqual(["when", "a", "setq", "b", "c"]);
  });

  it("leave out, in the tree, the steps under a folded row", () => {
    expect(treeHeads((shown) => [stepKey(shown, 0)])).toEqual(["when", "setq", "b", "c"]);
    expect(treeHeads((shown) => [stepKey(shown, 1)])).toEqual(["when", "a", "setq"]);
  });

  it("follow, in the flow, each section's opened calls with that section's steps", () => {
    const shown = diagram("(defun f ()\n  (cond ((p) (a))\n        ((q) (b))))");
    const cond = shown.definitions[0]?.body.steps[0] as Step;
    const opened = Object.fromEntries(
      cond.sections.map((section) => [spanKey(section.slots[0] as Slot), true]),
    );
    expect(stepsShownIn("flow", shown, opened, {}).map((step) => step.head)).toEqual([
      "cond",
      "p",
      "a",
      "q",
      "b",
    ]);
  });

  it("are, in the blocks, the opened calls under the ones drawn in place", () => {
    expect(heads("blocks", opening())).toEqual(["message", "save-buffer"]);
    expect(heads("blocks", opening("four"))).toEqual(["message", "four", "save-buffer"]);
  });

  it("leave out, in the blocks, an opened mark on a call that is drawn in place", () => {
    expect(heads("blocks", opening("one"))).toEqual(["message", "save-buffer"]);
  });
});

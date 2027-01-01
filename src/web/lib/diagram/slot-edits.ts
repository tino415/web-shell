import type { SyntaxTree } from "../lisp";
import type { TextPatch } from "../text/contract";
import type { Slot, Step } from "./diagram";
import { insertion } from "./patches";
import { removal } from "./text-layout";

export function replaceSlot(_tree: SyntaxTree, slot: Slot, text: string): TextPatch[] {
  return [{ from: slot.start, to: slot.end, insert: text }];
}

export function addSlot(_tree: SyntaxTree, step: Step, text: string): TextPatch[] {
  if (step.node.kind !== "list") throw new Error("Only a call takes arguments");
  const last = step.node.children.at(-1);
  return [insertion(last ? last.end : step.node.start + 1, last ? ` ${text}` : text)];
}

export function removeSlot(tree: SyntaxTree, slot: Slot): TextPatch[] {
  return [removal(tree, slot)];
}

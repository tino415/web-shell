import type { KernelEditor } from "../editor.svelte";
import { bufferNatives } from "./buffers";
import { helpNatives } from "./help";
import { keyNatives } from "./keys";
import { minibufferNatives } from "./minibuffer";
import { modeNatives } from "./modes";

export function defineKernelNatives(editor: KernelEditor): void {
  for (const native of [
    ...bufferNatives(editor),
    ...keyNatives(editor),
    ...modeNatives(editor),
    ...minibufferNatives(editor),
    ...helpNatives(editor),
  ]) {
    editor.lisp.defineFunction(native);
  }
}

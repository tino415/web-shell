import type { Editor } from "../kernel/contract";
import { intern, type LispValue } from "../lisp";
import { styleOf, type DiagramStyle } from "./style";
import type { StyleStore } from "./style-store";

export const STYLE_VARIABLE = "diagram-style";

export function defineStyleVariable(editor: Editor, store: StyleStore): void {
  let value = $state.raw<LispValue>(intern(store.load()));
  editor.lisp.defineVariable({
    name: STYLE_VARIABLE,
    doc: "How every diagram draws a program: flow, blocks or tree.",
    get: () => value,
    set: (next) => (value = next),
  });
}

export function styleIn(editor: Editor): DiagramStyle {
  return editor.lisp.isBound(STYLE_VARIABLE)
    ? styleOf(editor.lisp.variable(STYLE_VARIABLE))
    : "flow";
}

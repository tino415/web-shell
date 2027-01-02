import type { Editor } from "../kernel/contract";
import { currentNameOf } from "../kernel/former-names";
import { arrayToList, intern, isSymbol, listToArray, type LispValue } from "../lisp";

const FIRST_STEPS_VARIABLE = "diagram-first-steps";

export function defineFirstStepsVariable(editor: Editor, names: readonly string[]): void {
  let value = $state.raw<LispValue>(arrayToList(names.map(intern)));
  editor.lisp.defineVariable({
    name: FIRST_STEPS_VARIABLE,
    doc: "The functions Add offers first inside a command.",
    get: () => value,
    set: (next) => (value = next),
  });
}

export function firstStepsIn(editor: Editor): string[] {
  if (!editor.lisp.isBound(FIRST_STEPS_VARIABLE)) return [];
  return listToArray(editor.lisp.variable(FIRST_STEPS_VARIABLE)).flatMap((item) =>
    isSymbol(item) ? [currentNameOf(editor.lisp, item.name)] : [],
  );
}

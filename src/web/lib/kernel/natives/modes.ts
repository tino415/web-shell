import { LispError } from "../../lisp/contract";
import {
  arrayToList,
  intern,
  isTruthy,
  listToArray,
  LispSymbol,
  type LispValue,
} from "../../lisp/values";
import type { ModeSpec, TouchRowEntry } from "../contract";
import type { KernelEditor } from "../editor.svelte";
import { parseKeySequence } from "../keys";
import {
  expression,
  keywordOptions,
  nameArgument,
  rest,
  stringArgument,
  wrongType,
  type KernelNative,
} from "./arguments";

export function modeNatives(editor: KernelEditor): KernelNative[] {
  return [
    {
      name: "define-mode",
      doc: "Define the mode NAME and its keymap NAME-map. Options: :label, :parent, :isolated and :touch-row, a list of commands (symbols) and keys (strings).",
      parameters: [expression("name"), rest("options")],
      category: "Modes",
      run: (name, ...options) => {
        editor.defineMode(modeSpecOf(nameArgument(name), keywordOptions(options)));
        return intern(nameArgument(name));
      },
    },
    {
      name: "add-hook",
      doc: "Add FUNCTION to the hook HOOK, a variable holding a list of functions; with APPEND, at its end.",
      parameters: [expression("hook"), expression("function"), expression("append", true)],
      category: "Modes",
      run: (hook, hookFunction, append = null) => {
        const name = nameArgument(hook);
        if (!editor.lisp.isBound(name)) {
          editor.lisp.defineVariable({ name, doc: "A hook: a list of functions to run." });
        }
        const functions = listToArray(editor.lisp.variable(name));
        if (functions.includes(hookFunction)) return null;
        const updated = isTruthy(append)
          ? [...functions, hookFunction]
          : [hookFunction, ...functions];
        editor.lisp.setVariable(name, arrayToList(updated));
        return null;
      },
    },
    {
      name: "remove-hook",
      doc: "Remove FUNCTION from the hook HOOK.",
      parameters: [expression("hook"), expression("function")],
      category: "Modes",
      run: (hook, hookFunction) => {
        const name = nameArgument(hook);
        if (!editor.lisp.isBound(name)) return null;
        const functions = listToArray(editor.lisp.variable(name));
        editor.lisp.setVariable(
          name,
          arrayToList(functions.filter((each) => each !== hookFunction)),
        );
        return null;
      },
    },
    {
      name: "run-hooks",
      doc: "Call each function of each hook named in HOOKS; a failing one is reported and the others still run.",
      parameters: [rest("hooks")],
      category: "Modes",
      run: async (...hooks) => {
        for (const hook of hooks) await editor.runHook(nameArgument(hook));
        return null;
      },
    },
  ];
}

function modeSpecOf(name: string, options: Map<string, LispValue>): ModeSpec {
  const spec: ModeSpec = { name };
  const label = options.get(":label");
  if (label !== undefined && label !== null) spec.label = stringArgument(label);
  const parent = options.get(":parent");
  if (parent !== undefined && parent !== null) spec.parent = nameArgument(parent);
  if (options.has(":isolated")) spec.isolated = isTruthy(options.get(":isolated") ?? null);
  if (options.has(":touch-row")) spec.touchRow = touchRowOf(options.get(":touch-row") ?? null);
  return spec;
}

function touchRowOf(value: LispValue): TouchRowEntry[] {
  return listToArray(value).map((item): TouchRowEntry => {
    if (item instanceof LispSymbol) return { command: item.name };
    if (typeof item !== "string") throw wrongType("stringp", item);
    const [key, ...more] = parseKeySequence(item);
    if (key === undefined || more.length > 0) {
      throw new LispError("error", `A touch row key is one key: ${item}`);
    }
    return { key };
  });
}

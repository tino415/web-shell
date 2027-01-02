import { printValue } from "../../lisp/printer";
import { shownNameIn } from "../../lisp/shown-name";
import type { KernelEditor } from "../editor.svelte";
import { currentNameOf } from "../former-names";
import { lookupKey, whereIs } from "../keymap";
import { formatKeySequence, parseKeySequence } from "../keys";
import { nameArgument, stringArgument, type KernelNative } from "./arguments";

export function helpNatives(editor: KernelEditor): KernelNative[] {
  return [
    {
      name: "describe-key",
      doc: "Say which command KEY runs.",
      parameters: [{ name: "key", kind: "key", prompt: "Describe key: " }],
      interactive: true,
      category: "Help",
      run: (key) => {
        const keys = parseKeySequence(stringArgument(key));
        const found = lookupKey(editor.keymapsOfCurrentBuffer(), keys);
        const written = formatKeySequence(keys);
        const text =
          found.kind === "command"
            ? `${written} runs ${shownNameIn(editor.lisp, found.command)}`
            : found.kind === "prefix"
              ? `${written} is a prefix key`
              : `${written} is undefined`;
        editor.message(text);
        return text;
      },
    },
    {
      name: "find-key",
      doc: "Say which keys run COMMAND.",
      parameters: [{ name: "command", kind: "command", prompt: "Find key of command: " }],
      interactive: true,
      category: "Help",
      run: (command) => {
        const name = currentNameOf(editor.lisp, nameArgument(command));
        const shown = shownNameIn(editor.lisp, name);
        const keys = whereIs(editor.keymapsOfCurrentBuffer(), name).map(formatKeySequence);
        const text =
          keys.length === 0 ? `${shown} is not on any key` : `${shown} is on ${keys.join(", ")}`;
        editor.message(text);
        return text;
      },
    },
    {
      name: "evaluate-expression",
      doc: "Read an expression, evaluate it and say its value.",
      parameters: [{ name: "expression", kind: "expression", prompt: "Evaluate: " }],
      interactive: true,
      category: "Help",
      run: async (expression) => {
        const value = await editor.lisp.evaluateSource(
          stringArgument(expression),
          "evaluate-expression",
        );
        const text = printValue(value);
        editor.message(text);
        return value;
      },
    },
  ];
}

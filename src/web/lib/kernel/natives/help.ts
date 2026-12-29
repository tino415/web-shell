import { printValue } from "../../lisp/printer";
import type { KernelEditor } from "../editor.svelte";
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
      label: "Describe key",
      category: "Help",
      run: (key) => {
        const keys = parseKeySequence(stringArgument(key));
        const found = lookupKey(editor.keymapsOfCurrentBuffer(), keys);
        const written = formatKeySequence(keys);
        const text =
          found.kind === "command"
            ? `${written} runs ${found.command}`
            : found.kind === "prefix"
              ? `${written} is a prefix key`
              : `${written} is undefined`;
        editor.message(text);
        return text;
      },
    },
    {
      name: "where-is",
      doc: "Say which keys run COMMAND.",
      parameters: [{ name: "command", kind: "command", prompt: "Where is command: " }],
      interactive: true,
      label: "Where is",
      category: "Help",
      run: (command) => {
        const name = nameArgument(command);
        const keys = whereIs(editor.keymapsOfCurrentBuffer(), name).map(formatKeySequence);
        const text =
          keys.length === 0 ? `${name} is not on any key` : `${name} is on ${keys.join(", ")}`;
        editor.message(text);
        return text;
      },
    },
    {
      name: "eval-expression",
      doc: "Read an expression, evaluate it and say its value.",
      parameters: [{ name: "expression", kind: "expression", prompt: "Eval: " }],
      interactive: true,
      label: "Eval",
      category: "Help",
      run: async (expression) => {
        const value = await editor.lisp.evaluateSource(
          stringArgument(expression),
          "eval-expression",
        );
        const text = printValue(value);
        editor.message(text);
        return value;
      },
    },
  ];
}

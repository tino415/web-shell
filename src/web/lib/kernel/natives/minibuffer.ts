import { isTruthy } from "../../lisp/values";
import { completionFrom } from "../completion";
import type { KernelEditor } from "../editor.svelte";
import { yOrNo } from "../parameter-readers";
import { expression, rest, stringArgument, textItems, type KernelNative } from "./arguments";

export function minibufferNatives(editor: KernelEditor): KernelNative[] {
  return [
    {
      name: "read-string",
      doc: "Read a text in the minibuffer with PROMPT, starting from INITIAL.",
      parameters: [expression("prompt"), expression("initial", true)],
      category: "Minibuffer",
      run: (prompt, initial = null) =>
        editor.minibuffer.read({
          prompt: stringArgument(prompt),
          initial: initial === null ? "" : stringArgument(initial),
        }),
    },
    {
      name: "completing-read",
      doc: "Read a text with PROMPT, offering COLLECTION, a list of strings or symbols, to pick from. With REQUIRE-MATCH, only one of them is accepted.",
      parameters: [
        expression("prompt"),
        expression("collection"),
        expression("require-match", true),
        expression("initial", true),
      ],
      category: "Minibuffer",
      run: (prompt, collection, requireMatch = null, initial = null) =>
        editor.minibuffer.read({
          prompt: stringArgument(prompt),
          completion: completionFrom(textItems(collection)),
          requireMatch: isTruthy(requireMatch),
          initial: initial === null ? "" : stringArgument(initial),
        }),
    },
    {
      name: "y-or-n-p",
      doc: "Ask QUESTION and return t for y, nil for n.",
      parameters: [expression("question")],
      category: "Minibuffer",
      run: (question) => yOrNo(editor, stringArgument(question)),
    },
    minibufferCommand(
      "minibuffer-accept",
      "Accept the input or the chosen candidate.",
      "Accept",
      () => editor.minibuffer.accept(),
    ),
    minibufferCommand(
      "minibuffer-complete",
      "Complete the input as far as the candidates agree.",
      "Complete",
      () => editor.minibuffer.complete(),
    ),
    minibufferCommand("minibuffer-next", "Choose the next candidate.", "Next", () =>
      editor.minibuffer.moveSelection(1),
    ),
    minibufferCommand("minibuffer-previous", "Choose the previous candidate.", "Previous", () =>
      editor.minibuffer.moveSelection(-1),
    ),
    {
      name: "message",
      doc: "Show the text FORMAT makes of ARGS in the echo area and keep it in the messages. Return the text.",
      parameters: [expression("format"), rest("args")],
      category: "Minibuffer",
      run: async (format, ...args) => {
        if (format === null) {
          editor.sayPrompt("");
          return null;
        }
        const text = stringArgument(await editor.lisp.call("format", [format, ...args]));
        editor.message(text);
        return text;
      },
    },
  ];
}

function minibufferCommand(
  name: string,
  doc: string,
  label: string,
  run: () => void,
): KernelNative {
  return { name, doc, parameters: [], interactive: true, label, category: "Minibuffer", run };
}

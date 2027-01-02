import { parseCommandParameters } from "../../lisp/command-parameters";
import { intern, isTruthy, list } from "../../lisp/values";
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
    {
      name: "read-form",
      doc: "Ask QUESTIONS on one form named TITLE. Each question is written as a parameter of defcommand. Return the answers as a property list, each under the name of its question.",
      parameters: [expression("title"), expression("questions")],
      category: "Minibuffer",
      run: async (title, questions) => {
        const { parameters } = parseCommandParameters(questions);
        const answers = await editor.readForm(stringArgument(title), parameters);
        return list(
          ...parameters.flatMap(({ name }, index) => [intern(`:${name}`), answers[index]!]),
        );
      },
    },
    minibufferCommand("accept-answer", "Accept the input or the chosen candidate.", () =>
      editor.minibuffer.accept(),
    ),
    minibufferCommand("complete-answer", "Complete the input as far as the candidates agree.", () =>
      editor.minibuffer.complete(),
    ),
    minibufferCommand("previous-question", "Go back to the question before on the form.", () =>
      editor.minibuffer.useTheFieldBefore(),
    ),
    minibufferCommand("select-next-answer", "Choose the next candidate.", () =>
      editor.minibuffer.moveSelection(1),
    ),
    minibufferCommand("select-previous-answer", "Choose the previous candidate.", () =>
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

function minibufferCommand(name: string, doc: string, run: () => void): KernelNative {
  return { name, doc, parameters: [], interactive: true, category: "Minibuffer", run };
}

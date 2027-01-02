import type { Parameter, ParameterKind } from "../lisp/contract";
import { nameAsWords, shownNameOf } from "../lisp/shown-name";
import { intern, type LispValue } from "../lisp/values";
import { completionFrom } from "./completion";
import type { Candidate, Editor } from "./contract";
import { userError } from "./failures";
import { whereIs, type Keymap } from "./keymap";
import { formatKeySequence, type KeySequence } from "./keys";

export interface ReaderEditor extends Editor {
  keymapsOfCurrentBuffer(): Keymap[];
  readKeySequence(prompt: string): Promise<KeySequence>;
}

type DefaultReader = (
  parameter: Parameter,
  prompt: string,
  editor: ReaderEditor,
) => Promise<LispValue>;

export function readWithDefaultReader(
  parameter: Parameter,
  editor: ReaderEditor,
): Promise<LispValue> {
  return defaultReaders[parameter.kind](parameter, promptOf(parameter), editor);
}

export function promptOf(parameter: Parameter): string {
  if (parameter.prompt !== undefined) return parameter.prompt;
  return `${nameAsWords(parameter.name)}: `;
}

export async function yOrNo(editor: Editor, question: string): Promise<boolean> {
  const completion = completionFrom([
    { value: "y", label: "Yes" },
    { value: "n", label: "No" },
  ]);
  let prompt = `${question}(y or n) `;
  for (;;) {
    const answer = (await editor.minibuffer.read({ prompt, completion })).trim().toLowerCase();
    if (answer === "y" || answer === "yes") return true;
    if (answer === "n" || answer === "no") return false;
    prompt = `Please answer y or n. ${question}(y or n) `;
  }
}

const readText: DefaultReader = (_parameter, prompt, editor) => editor.minibuffer.read({ prompt });

const readPath: DefaultReader = (_parameter, prompt, editor) =>
  editor.minibuffer.read({ prompt, initial: folderWithSlash(editor.current?.directory ?? "~") });

const defaultReaders: Record<ParameterKind, DefaultReader> = {
  string: readText,
  expression: readText,
  file: readPath,
  directory: readPath,
  number: async (_parameter, prompt, editor) => {
    const text = await editor.minibuffer.read({ prompt });
    const number = Number(text.trim());
    if (text.trim() === "" || Number.isNaN(number)) throw userError(`Not a number: ${text}`);
    return number;
  },
  boolean: async (_parameter, prompt, editor) => ((await yOrNo(editor, prompt)) ? true : null),
  buffer: (_parameter, prompt, editor) =>
    editor.minibuffer.read({
      prompt,
      completion: completionFrom(bufferNamesCurrentLast(editor)),
      requireMatch: true,
    }),
  command: (_parameter, prompt, editor) =>
    readSymbol(
      editor,
      prompt,
      functionsNamed(editor, (kind) => kind === "command"),
    ),
  function: (_parameter, prompt, editor) =>
    readSymbol(
      editor,
      prompt,
      functionsNamed(editor, (kind) => kind === "command" || kind === "function"),
    ),
  variable: (_parameter, prompt, editor) =>
    readSymbol(
      editor,
      prompt,
      editor.lisp.describeVariables().map(({ name }) => ({ name, answer: { value: name } })),
    ),
  choice: (parameter, prompt, editor) =>
    editor.minibuffer.read({
      prompt,
      completion: completionFrom(parameter.choices ?? []),
      requireMatch: true,
    }),
  key: async (_parameter, prompt, editor) =>
    formatKeySequence(await editor.readKeySequence(prompt)),
};

interface Named {
  name: string;
  answer: Candidate;
}

async function readSymbol(
  editor: Editor,
  prompt: string,
  named: readonly Named[],
): Promise<LispValue> {
  const chosen = await editor.minibuffer.read({
    prompt,
    completion: completionFrom(
      named.map(({ answer }) => answer),
      spellingOfAName,
    ),
    requireMatch: true,
  });
  return intern(named.find(({ answer }) => answer.value === chosen)?.name ?? chosen);
}

function spellingOfAName(text: string): string {
  return text.trim().toLowerCase().replaceAll("-", " ").replace(/\s+/g, " ");
}

function functionsNamed(editor: ReaderEditor, isWanted: (kind: string) => boolean): Named[] {
  const keymaps = editor.keymapsOfCurrentBuffer();
  return editor.lisp
    .describeFunctions()
    .filter((description) => isWanted(description.kind))
    .map((description) => {
      const keys = whereIs(keymaps, description.name)[0];
      const answer: Candidate = { value: shownNameOf(description) };
      if (keys !== undefined) answer.detail = formatKeySequence(keys);
      return { name: description.name, answer };
    });
}

function bufferNamesCurrentLast(editor: Editor): string[] {
  const others = editor.buffers.filter((buffer) => buffer !== editor.current);
  const current = editor.current ? [editor.current] : [];
  return [...others, ...current].map((buffer) => buffer.name);
}

function folderWithSlash(directory: string): string {
  return directory.endsWith("/") ? directory : `${directory}/`;
}

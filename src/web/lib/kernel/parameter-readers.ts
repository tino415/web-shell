import type { Parameter, ParameterKind } from "../lisp/contract";
import { nameAsWords, shownNameOf } from "../lisp/shown-name";
import { intern, type LispValue } from "../lisp/values";
import { completionFrom } from "./completion";
import type { Candidate, Editor, FormQuestion, QuestionOfKind, TextQuestion } from "./contract";
import { userError } from "./failures";
import { whereIs, type Keymap } from "./keymap";
import { formatKeySequence, type KeySequence } from "./keys";

export interface ReaderEditor extends Editor {
  keymapsOfCurrentBuffer(): Keymap[];
  readKeySequence(prompt: string): Promise<KeySequence>;
  registeredQuestion(kind: ParameterKind): QuestionOfKind | undefined;
}

export async function readOnTheSheet(
  parameter: Parameter,
  editor: ReaderEditor,
): Promise<LispValue> {
  const question = textQuestionOf(parameter, editor);
  if (question) return question.valueOf(await editor.minibuffer.read(question.request));
  if (parameter.kind === "boolean") {
    return (await yOrNo(editor, promptOf(parameter))) ? true : null;
  }
  return formatKeySequence(await editor.readKeySequence(promptOf(parameter)));
}

export function formQuestionOf(parameter: Parameter, editor: ReaderEditor): FormQuestion {
  const question = editor.registeredQuestion(parameter.kind)
    ? undefined
    : questionWithButtons(parameter);
  return {
    label: promptOf(parameter).trim().replace(/:$/, ""),
    optional: parameter.optional === true,
    ...(question ?? textQuestionForAField(parameter, editor)),
  };
}

export function promptOf(parameter: Parameter): string {
  if (parameter.prompt !== undefined) return parameter.prompt;
  return `${nameAsWords(parameter.name)}: `;
}

export async function yOrNo(editor: Editor, question: string): Promise<boolean> {
  const completion = completionFrom([yes, no]);
  let prompt = `${question}(y or n) `;
  for (;;) {
    const answer = (await editor.minibuffer.read({ prompt, completion })).trim().toLowerCase();
    if (answer === "y" || answer === "yes") return true;
    if (answer === "n" || answer === "no") return false;
    prompt = `Please answer y or n. ${question}(y or n) `;
  }
}

const yes: Candidate = { value: "y", label: "Yes" };
const no: Candidate = { value: "n", label: "No" };
const choicesThatFitARow = 4;

function questionWithButtons(
  parameter: Parameter,
): Pick<FormQuestion, "request" | "valueOf" | "buttons"> | undefined {
  const prompt = promptOf(parameter);
  if (parameter.kind === "boolean") {
    return {
      request: { prompt, initial: no.value },
      valueOf: (text) => (text === yes.value ? true : null),
      buttons: [no, yes],
    };
  }
  const choices = parameter.kind === "choice" ? (parameter.choices ?? []) : [];
  if (choices.length === 0 || choices.length > choicesThatFitARow) return undefined;
  return {
    request: { prompt },
    valueOf: asTyped,
    buttons: choices.map((value) => ({ value })),
  };
}

function textQuestionForAField(parameter: Parameter, editor: ReaderEditor): TextQuestion {
  const question = textQuestionOf(parameter, editor)!;
  const { request } = question;
  return {
    request: parameter.optional ? { ...request, initial: undefined } : request,
    valueOf: (text) => question.valueOf(text),
  };
}

function textQuestionOf(parameter: Parameter, editor: ReaderEditor): TextQuestion | undefined {
  const registered = editor.registeredQuestion(parameter.kind);
  if (registered) return registered(parameter, editor);
  const { kind } = parameter;
  if (kind === "boolean" || kind === "key") return undefined;
  return defaultQuestions[kind](parameter, promptOf(parameter), editor);
}

type DefaultQuestion = (parameter: Parameter, prompt: string, editor: ReaderEditor) => TextQuestion;

const asTyped = (text: string): LispValue => text;

const askText: DefaultQuestion = (_parameter, prompt) => ({
  request: { prompt },
  valueOf: asTyped,
});

const askPath: DefaultQuestion = (_parameter, prompt, editor) => ({
  request: { prompt, initial: folderWithSlash(editor.current?.directory ?? "~") },
  valueOf: asTyped,
});

const defaultQuestions: Record<Exclude<ParameterKind, "boolean" | "key">, DefaultQuestion> = {
  string: askText,
  expression: askText,
  file: askPath,
  directory: askPath,
  number: (_parameter, prompt) => ({
    request: { prompt },
    valueOf: (text) => {
      const number = Number(text.trim());
      if (text.trim() === "" || Number.isNaN(number)) throw userError(`Not a number: ${text}`);
      return number;
    },
  }),
  buffer: (_parameter, prompt, editor) => askListed(prompt, bufferNamesCurrentLast(editor)),
  command: (_parameter, prompt, editor) =>
    askSymbol(
      prompt,
      functionsNamed(editor, (kind) => kind === "command"),
    ),
  function: (_parameter, prompt, editor) =>
    askSymbol(
      prompt,
      functionsNamed(editor, (kind) => kind === "command" || kind === "function"),
    ),
  variable: (_parameter, prompt, editor) =>
    askSymbol(
      prompt,
      editor.lisp.describeVariables().map(({ name }) => ({ name, answer: { value: name } })),
    ),
  choice: (parameter, prompt) => askListed(prompt, parameter.choices ?? []),
};

function askListed(prompt: string, names: readonly string[]): TextQuestion {
  return {
    request: { prompt, completion: completionFrom(names), requireMatch: true },
    valueOf: asTyped,
  };
}

interface Named {
  name: string;
  answer: Candidate;
}

function askSymbol(prompt: string, named: readonly Named[]): TextQuestion {
  return {
    request: {
      prompt,
      completion: completionFrom(
        named.map(({ answer }) => answer),
        spellingOfAName,
      ),
      requireMatch: true,
    },
    valueOf: (chosen) =>
      intern(named.find(({ answer }) => answer.value === chosen)?.name ?? chosen),
  };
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

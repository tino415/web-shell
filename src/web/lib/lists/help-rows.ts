import type { Buffer, Editor, Mode } from "../kernel/contract";
import { userError } from "../kernel/failures";
import { bindingsAfter, whereIs, type KeyBinding, type Keymap } from "../kernel/keymap";
import { formatKeySequence, type KeySequence } from "../kernel/keys";
import type { CommandStart, LineSender, LogEntry, RanCommand, SentLine } from "../kernel/ran-log";
import type { FunctionDescription, Parameter } from "../lisp/contract";
import { nameAsWords, shownNameIn, shownNameOf } from "../lisp/shown-name";
import { intern } from "../lisp/values";
import { parentOf } from "../machine/paths";
import type { CalledFrom } from "./called-from";
import type { CardFact, CardSpec } from "./card-content.svelte";
import type { ListRow } from "./list-content.svelte";
import { cardKind } from "./open-card";
import { listKind } from "./open-list";

export function bufferRows(editor: Editor): ListRow[] {
  return editor.buffers.map((buffer) => ({
    id: String(buffer.id),
    title: buffer.name,
    fields: {
      kind: modeLabel(editor, buffer.mode),
      folder: folderShownOf(buffer),
      get state() {
        return editor.stateOf(buffer);
      },
    },
    run: () => showIfOpen(editor, buffer),
  }));
}

function folderShownOf({ kind, path, directory }: Buffer): string | undefined {
  if (kind === listKind || kind === cardKind) return undefined;
  return path === undefined ? directory : parentOf(path);
}

export function showIfOpen(editor: Editor, buffer: Buffer): boolean {
  const isOpen = isOpenOrSaysSo(editor, buffer);
  if (isOpen) editor.show(buffer);
  return isOpen;
}

export function isOpenOrSaysSo(editor: Editor, buffer: Buffer): boolean {
  const isOpen = editor.buffers.includes(buffer);
  if (!isOpen) editor.message(`${buffer.name} is closed`);
  return isOpen;
}

export function bindingRows(editor: Editor, from: CalledFrom): ListRow[] {
  return commandBindings(from.keymaps, []).map((binding) =>
    commandRow(editor, from, binding.keys, commandOf(binding)),
  );
}

export function commandListRows(editor: Editor, from: CalledFrom): ListRow[] {
  return editor.lisp
    .describeFunctions()
    .filter((description) => description.kind === "command")
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((description) => ({
      title: nameAsWords(description.name),
      detail: description.category,
      keys: shortestKeys(from.keymaps, description.name),
      run: () => runFrom(editor, from, description.name),
    }));
}

export function functionCard(editor: Editor, name: string, from: CalledFrom): CardSpec {
  const description = describedFunction(editor, name);
  return {
    title: shownNameOf(description),
    kind: nameAsWords(description.kind),
    facts: () => functionFacts(describedFunction(editor, name), from),
    actions:
      description.kind === "command"
        ? [{ label: "Run", run: () => runFrom(editor, from, name, "card") }]
        : [],
    from,
  };
}

function describedFunction(editor: Editor, name: string): FunctionDescription {
  const description = editor.lisp.describeFunction(name);
  if (description === undefined) throw userError(`${name} is not a function`);
  return description;
}

function functionFacts(description: FunctionDescription, from: CalledFrom): CardFact[] {
  const keys = whereIs(from.keymaps, description.name).map(formatKeySequence);
  return [
    { name: "Does", value: description.doc || "Not documented." },
    { name: "Asks", value: parametersText(description.parameters) },
    { name: "Keys", value: keys.join(", ") || "None", isCode: keys.length > 0 },
    { name: "Defined", value: definedAtText(description) },
  ];
}

export function modeRows(editor: Editor, from: CalledFrom): ListRow[] {
  if (from.buffer === undefined) return [{ title: "No buffer is open." }];
  return modeChain(editor, from.buffer.mode).flatMap((mode) => [
    { title: mode.label, detail: modeHeading(mode) },
    ...commandBindings([mode.keymap], [])
      .filter((binding) => ownsBinding(mode.keymap, binding))
      .map((binding) => commandRow(editor, from, binding.keys, commandOf(binding))),
  ]);
}

export function messageRows(editor: Editor): ListRow[] {
  return editor.ranLog.entries.flatMap((entry) => rowsOfEntry(editor, entry));
}

function rowsOfEntry(editor: Editor, entry: LogEntry): ListRow[] {
  if (entry.kind === "said") return [{ title: entry.text }];
  if (entry.kind === "sent") return [sentLineRow(entry)];
  return [ranCommandRow(editor, entry), ...entry.lines.map(sentLineRow)];
}

function ranCommandRow(editor: Editor, ran: RanCommand): ListRow {
  const { command, startedBy, at, times } = ran;
  const shown = nameAsWords(command.name);
  const origin = [definedAtText(command), timeOfDay(at)].join(", ");
  return {
    title: times === 1 ? shown : `${shown}, ${times} times`,
    detail: `${origin}${endingOf(ran)}`,
    keys: startedBy,
    run: () => editor.runCommand("describe-function", [intern(command.name)], "list"),
  };
}

function endingOf({ failure }: RanCommand): string {
  if (failure === undefined) return "";
  return failure.kind === "quit" ? ". Quit" : `. Failed: ${failure.text}`;
}

function timeOfDay(at: Date): string {
  return [at.getHours(), at.getMinutes(), at.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

const senderInWords: Record<LineSender, string> = {
  "shell-run": "shell-run, in a buffer of its own",
  "shell-send": "shell-send",
  "shell-insert": "shell-insert",
  "shell-lines": "shell-lines, not shown in the shell",
};

function sentLineRow({ sender, line }: SentLine): ListRow {
  return { title: `$ ${line}`, detail: senderInWords[sender] };
}

const deepestPrefix = 6;

function commandBindings(keymaps: readonly Keymap[], prefix: KeySequence): KeyBinding[] {
  if (prefix.length >= deepestPrefix) return [];
  return bindingsAfter(keymaps, prefix).flatMap((binding) =>
    binding.target.kind === "prefix" ? commandBindings(keymaps, binding.keys) : [binding],
  );
}

function ownsBinding(keymap: Keymap, binding: KeyBinding): boolean {
  return keymap
    .entries()
    .some((own) => formatKeySequence(own.keys) === formatKeySequence(binding.keys));
}

function commandOf(binding: KeyBinding): string {
  return binding.target.kind === "command" ? binding.target.command : "";
}

function commandRow(editor: Editor, from: CalledFrom, keys: KeySequence, command: string): ListRow {
  const description = editor.lisp.describeFunction(command);
  return {
    title: shownNameIn(editor.lisp, command),
    detail: firstLine(description?.doc ?? ""),
    keys: formatKeySequence(keys),
    run: () => runFrom(editor, from, command),
  };
}

async function runFrom(
  editor: Editor,
  from: CalledFrom,
  command: string,
  startedBy: CommandStart = "list",
): Promise<void> {
  if (from.buffer !== undefined && !showIfOpen(editor, from.buffer)) return;
  await editor.runCommand(command, undefined, startedBy);
}

function shortestKeys(keymaps: readonly Keymap[], command: string): string | undefined {
  const [shortest] = whereIs(keymaps, command);
  return shortest === undefined ? undefined : formatKeySequence(shortest);
}

function modeChain(editor: Editor, name: string): Mode[] {
  const chain: Mode[] = [];
  let mode = editor.modeNamed(name);
  while (mode !== undefined && !chain.includes(mode)) {
    chain.push(mode);
    mode = mode.parent === undefined ? undefined : editor.modeNamed(mode.parent);
  }
  return chain;
}

function modeHeading(mode: Mode): string {
  return mode.parent === undefined ? mode.name : `${mode.name}, from ${mode.parent}`;
}

export function modeLabel(editor: Editor, name: string): string {
  return editor.modeNamed(name)?.label ?? name;
}

function parametersText(parameters: readonly Parameter[]): string {
  if (parameters.length === 0) return "Nothing";
  return parameters.map(parameterText).join(", ");
}

function parameterText(parameter: Parameter): string {
  const marker = parameter.rest ? "&rest " : parameter.optional ? "&optional " : "";
  return `${marker}${parameter.name} (${parameter.kind})`;
}

function definedAtText(description: FunctionDescription): string {
  if (description.definedAt !== undefined) return description.definedAt.origin;
  return description.native ? "Built in" : "Unknown";
}

function firstLine(text: string): string {
  return text.split("\n", 1)[0] ?? "";
}

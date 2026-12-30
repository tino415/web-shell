import type { Buffer, Editor, Mode } from "../kernel/contract";
import { bindingsAfter, whereIs, type KeyBinding, type Keymap } from "../kernel/keymap";
import { formatKeySequence, type KeySequence } from "../kernel/keys";
import type { FunctionDescription, Parameter } from "../lisp/contract";
import type { ListRow } from "./list-content.svelte";

export interface CalledFrom {
  buffer: Buffer | undefined;
  keymaps: readonly Keymap[];
}

export function calledFrom(editor: Editor): CalledFrom {
  return { buffer: editor.current, keymaps: editor.activeKeymaps() };
}

export function bufferRows(editor: Editor): ListRow[] {
  return editor.buffers.map((buffer) => ({
    title: buffer.name,
    detail: [modeLabel(editor, buffer.mode), buffer.path].filter(Boolean).join(" · "),
    run: () => showIfOpen(editor, buffer),
  }));
}

function showIfOpen(editor: Editor, buffer: Buffer): boolean {
  const open = editor.buffers.includes(buffer);
  if (open) editor.show(buffer);
  else editor.message(`${buffer.name} is closed`);
  return open;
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
      title: description.name,
      detail: description.category,
      keys: shortestKeys(from.keymaps, description.name),
      run: () => runFrom(editor, from, description.name),
    }));
}

export function functionRows(editor: Editor, name: string, from: CalledFrom): ListRow[] {
  const description = editor.lisp.describeFunction(name);
  if (description === undefined) return [{ title: `${name} is not a function` }];
  const rows: ListRow[] = [
    { title: description.kind, detail: "Kind" },
    { title: parametersText(description.parameters), detail: "Parameters" },
    { title: description.doc || "Not documented.", detail: "Documentation" },
    { title: definedAtText(description), detail: "Defined" },
  ];
  if (description.kind !== "command") return rows;
  return [
    ...rows,
    {
      title: description.label ?? description.name,
      detail: "Run it",
      keys: shortestKeys(from.keymaps, description.name),
      run: () => runFrom(editor, from, description.name),
    },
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
  return editor.messages.map((text) => ({ title: text }));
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
    title: description?.label ?? command,
    detail: firstLine(description?.doc ?? ""),
    keys: formatKeySequence(keys),
    run: () => runFrom(editor, from, command),
  };
}

async function runFrom(editor: Editor, from: CalledFrom, command: string): Promise<void> {
  if (from.buffer !== undefined && !showIfOpen(editor, from.buffer)) return;
  await editor.runCommand(command);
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

function modeLabel(editor: Editor, name: string): string {
  return editor.modeNamed(name)?.label ?? name;
}

function parametersText(parameters: readonly Parameter[]): string {
  if (parameters.length === 0) return "None";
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

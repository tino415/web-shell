import { LispError, type NativeFunction, type Parameter } from "../../lisp/contract";
import { printValue } from "../../lisp/printer";
import { intern, list, listToArray, LispSymbol, type LispValue } from "../../lisp/values";
import type { Buffer } from "../contract";
import type { KernelEditor } from "../editor.svelte";
import { Keymap } from "../keymap";

export type NativeCategory = "Buffers" | "Keys" | "Modes" | "Minibuffer" | "Help";

export interface KernelNative extends NativeFunction {
  category: NativeCategory;
}

export function expression(name: string, optional = false): Parameter {
  return optional ? { name, kind: "expression", optional: true } : { name, kind: "expression" };
}

export function rest(name: string): Parameter {
  return { name, kind: "expression", rest: true };
}

export function wrongType(predicate: string, value: LispValue): LispError {
  return new LispError(
    "wrong-type-argument",
    `Wrong type argument: ${predicate}, ${printValue(value)}`,
    list(intern(predicate), value),
  );
}

export function stringArgument(value: LispValue): string {
  if (typeof value !== "string") throw wrongType("stringp", value);
  return value;
}

export function nameArgument(value: LispValue): string {
  if (value instanceof LispSymbol) return value.name;
  return stringArgument(value);
}

export function keymapArgument(value: LispValue): Keymap {
  if (!(value instanceof Keymap)) throw wrongType("keymapp", value);
  return value;
}

export function bufferArgument(editor: KernelEditor, value: LispValue): Buffer | undefined {
  if (value === null) return editor.current;
  if (typeof value === "string") return editor.bufferNamed(value);
  if (editor.buffers.includes(value as Buffer)) return value as Buffer;
  throw wrongType("bufferp", value);
}

export function existingBuffer(editor: KernelEditor, value: LispValue): Buffer {
  const buffer = bufferArgument(editor, value);
  if (buffer) return buffer;
  throw new LispError(
    "user-error",
    value === null ? "No current buffer" : `No buffer named ${printValue(value)}`,
  );
}

export function keywordOptions(items: readonly LispValue[]): Map<string, LispValue> {
  const options = new Map<string, LispValue>();
  for (let index = 0; index < items.length; index += 2) {
    const key = items[index];
    if (!(key instanceof LispSymbol) || !key.isKeyword) throw wrongType("keywordp", key ?? null);
    options.set(key.name, items[index + 1] ?? null);
  }
  return options;
}

export function textItems(value: LispValue): string[] {
  return listToArray(value).map(nameArgument);
}

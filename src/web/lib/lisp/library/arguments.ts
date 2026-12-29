import { argsOutOfRange, wrongType } from "../errors";
import { parametersFrom } from "../parameters";
import { arrayToList, Cons, LispSymbol, type LispValue } from "../values";
import type { Builtin, LibraryCategory } from "./host";

export function builtinsIn(category: LibraryCategory) {
  return (name: string, signature: string, doc: string, run: Builtin["run"]): Builtin => ({
    name,
    doc,
    parameters: parametersFrom(signature),
    category,
    run,
  });
}

export function numberArgument(value: LispValue): number {
  if (typeof value !== "number") throw wrongType("numberp", value);
  return value;
}

export function integerArgument(value: LispValue): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw wrongType("integerp", value);
  return value;
}

export function stringArgument(value: LispValue): string {
  if (typeof value !== "string") throw wrongType("stringp", value);
  return value;
}

export function symbolArgument(value: LispValue): LispSymbol {
  if (!(value instanceof LispSymbol)) throw wrongType("symbolp", value);
  return value;
}

export function textOf(value: LispValue): string {
  if (value === null) return "nil";
  if (value === true) return "t";
  if (value instanceof LispSymbol) return value.name;
  return stringArgument(value);
}

export function listArgument(value: LispValue): Cons | null {
  if (value !== null && !(value instanceof Cons)) throw wrongType("listp", value);
  return value;
}

export function properListItems(value: LispValue): LispValue[] {
  let rest = listArgument(value);
  const items: LispValue[] = [];
  while (rest !== null) {
    items.push(rest.car);
    if (rest.cdr !== null && !(rest.cdr instanceof Cons)) throw wrongType("listp", value);
    rest = rest.cdr;
  }
  return items;
}

export function sequenceItems(value: LispValue): LispValue[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return [...value].map((char) => char.codePointAt(0) as number);
  return properListItems(value);
}

export function sameKindOfSequence(original: LispValue, items: LispValue[]): LispValue {
  if (Array.isArray(original)) return items;
  if (typeof original === "string") return String.fromCodePoint(...items.map(numberArgument));
  return arrayToList(items);
}

export function indexArgument(value: LispValue, length: number, ...context: LispValue[]): number {
  const index = integerArgument(value);
  if (index < 0 || index >= length) throw argsOutOfRange(...context, value);
  return index;
}

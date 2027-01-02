import type { Editor } from "../kernel/contract";
import { currentNameOf } from "../kernel/former-names";
import { stringArgument, wrongType } from "../kernel/natives/arguments";
import type { PlaceOfStart } from "../kernel/ran-log";
import { LispError } from "../lisp/contract";
import { displayValue, printValue } from "../lisp/printer";
import {
  isCons,
  isLispFunction,
  isSymbol,
  list,
  listToArray,
  type LispValue,
} from "../lisp/values";
import type { CardFact, CardSpec } from "./card-content.svelte";
import {
  ordersOf,
  type FieldKind,
  type FieldValue,
  type ListField,
  type ListRow,
  type ListSpec,
} from "./list-content.svelte";

type Properties = ReadonlyMap<string, LispValue>;

interface RowOptions {
  fields: readonly ListField[];
  open: LispValue;
}

const listOptions = [":fields", ":sort", ":open", ":actions"];
const cardOptions = [":kind", ":actions"];

export function listOfLisp(
  editor: Editor,
  rows: LispValue,
  options: Properties,
): Omit<ListSpec, "title"> {
  refuseUnknownOptions("show-list", options, listOptions);
  const fields = fieldsOfLisp(options.get(":fields") ?? null);
  const open = options.get(":open") ?? null;
  if (open !== null) refuseWhatCannotBeCalled(open);
  return {
    rows: async () => rowsOfLisp(editor, await valueByNow(editor, rows), { fields, open }),
    fields,
    sortedBy: sortedByOfLisp(options.get(":sort") ?? null, fields),
    actions: labelledCalls(options.get(":actions") ?? null).map(({ label, callee }) => ({
      label,
      run: (marked) => call(editor, callee, "list", [list(...marked.map(({ title }) => title))]),
    })),
  };
}

export function cardOfLisp(
  editor: Editor,
  title: string,
  facts: LispValue,
  options: Properties,
): CardSpec {
  refuseUnknownOptions("show-card", options, cardOptions);
  const kind = options.get(":kind") ?? null;
  return {
    title,
    kind: kind === null ? undefined : stringArgument(kind),
    facts: async () => factsOfLisp(await valueByNow(editor, facts)),
    actions: labelledCalls(options.get(":actions") ?? null).map(({ label, callee }) => ({
      label,
      run: () => call(editor, callee, "card", [title]),
    })),
  };
}

function factsOfLisp(facts: LispValue): CardFact[] {
  return listToArray(facts).flatMap((fact) => {
    const [name, value] = nameAndValueOf(fact);
    const shown = { name: stringArgument(name), value: displayValue(value) };
    return value === null ? [] : [shown];
  });
}

function nameAndValueOf(pair: LispValue): [LispValue, LispValue] {
  if (!isCons(pair)) return [null, null];
  return [pair.car, isCons(pair.cdr) ? pair.cdr.car : pair.cdr];
}

function refuseUnknownOptions(caller: string, options: Properties, known: readonly string[]): void {
  const unknown = [...options.keys()].find((name) => !known.includes(name));
  if (unknown !== undefined) throw new LispError("error", `${caller} has no option ${unknown}`);
}

function fieldsOfLisp(value: LispValue): ListField[] {
  const fields = listToArray(value).map((field) => {
    const [name = null, label = null, kind = null] = listToArray(field);
    return { name: keywordOf(name), label: stringArgument(label), kind: fieldKindOf(kind) };
  });
  refuseLabelsOfTwoOrders(fields);
  return fields;
}

function refuseLabelsOfTwoOrders(fields: readonly ListField[]): void {
  const labels = ordersOf({ fields }).map(({ label }) => label);
  const taken = labels.find((label, index) => labels.indexOf(label) !== index);
  if (taken !== undefined)
    throw new LispError("error", `The list can be sorted by one "${taken}" only`);
}

function keywordOf(value: LispValue): string {
  if (!isSymbol(value) || !value.isKeyword) throw wrongType("keywordp", value);
  return value.name;
}

function fieldKindOf(kind: LispValue): FieldKind | undefined {
  if (kind === null) return undefined;
  if (nameOf(kind) === "number") return "number";
  throw new LispError("error", `The kind of a field is number or left out: ${printValue(kind)}`);
}

function sortedByOfLisp(sort: LispValue, fields: readonly ListField[]): string | undefined {
  if (sort === null) return undefined;
  const name = keywordOf(sort);
  if (fields.some((field) => field.name === name)) return name;
  throw new LispError("error", `The list has no field ${name} to sort by`);
}

function labelledCalls(actions: LispValue): { label: string; callee: LispValue }[] {
  return listToArray(actions).map((action) => {
    const [first = null, callee = null] = listToArray(action);
    const label = stringArgument(first);
    refuseWhatCannotBeCalled(callee);
    return { label, callee };
  });
}

async function valueByNow(editor: Editor, value: LispValue): Promise<LispValue> {
  return canBeCalled(value) ? editor.callFunction(value, []) : value;
}

function rowsOfLisp(editor: Editor, rows: LispValue, options: RowOptions): ListRow[] {
  return listToArray(rows).map((row) => rowOfProperties(editor, propertiesOf(row), options));
}

function rowOfProperties(
  editor: Editor,
  properties: Properties,
  { fields, open }: RowOptions,
): ListRow {
  const title = textOf(properties.get(":title")) ?? "";
  return {
    title,
    detail: textOf(properties.get(":detail")),
    keys: textOf(properties.get(":keys")),
    fields: Object.fromEntries(
      fields.map(({ name }) => [name, fieldValueOf(properties.get(name))]),
    ),
    run: actionOf(editor, properties) ?? openingOf(editor, open, title),
  };
}

function fieldValueOf(value: LispValue = null): FieldValue | undefined {
  if (value === null) return undefined;
  return typeof value === "number" ? value : displayValue(value);
}

function actionOf(editor: Editor, properties: Properties): (() => unknown) | undefined {
  const action = properties.get(":action") ?? null;
  if (canBeCalled(action)) return () => call(editor, action, "list");
  const command = nameOf(properties.get(":command"));
  if (command !== undefined) return () => editor.runCommand(command, undefined, "list");
  return undefined;
}

function openingOf(editor: Editor, open: LispValue, title: string): (() => unknown) | undefined {
  return open === null ? undefined : () => call(editor, open, "list", [title]);
}

function call(
  editor: Editor,
  callee: LispValue,
  startedBy: PlaceOfStart,
  args?: readonly LispValue[],
): Promise<unknown> {
  if (isSymbol(callee) && isCommand(editor, callee.name))
    return editor.runCommand(callee.name, args, startedBy);
  return editor.callFunction(callee, args ?? []);
}

function isCommand(editor: Editor, name: string): boolean {
  return editor.lisp.describeFunction(currentNameOf(editor.lisp, name))?.kind === "command";
}

function refuseWhatCannotBeCalled(value: LispValue): void {
  if (!canBeCalled(value)) throw wrongType("functionp", value);
}

function canBeCalled(value: LispValue): boolean {
  return isSymbol(value) || isLispFunction(value) || isQuotedLambda(value);
}

function isQuotedLambda(value: LispValue): boolean {
  return isCons(value) && isSymbol(value.car) && value.car.name === "lambda";
}

function propertiesOf(row: LispValue): Map<string, LispValue> {
  const items = listToArray(row);
  const properties = new Map<string, LispValue>();
  for (let index = 0; index + 1 < items.length; index += 2) {
    const key = items[index];
    if (isSymbol(key)) properties.set(key.name, items[index + 1] ?? null);
  }
  return properties;
}

function textOf(value: LispValue | undefined): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return nameOf(value);
}

function nameOf(value: LispValue | undefined): string | undefined {
  if (typeof value === "string" && value !== "") return value;
  return isSymbol(value) && value.name !== "nil" ? value.name : undefined;
}

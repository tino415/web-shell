import type { Editor } from "../kernel/contract";
import { currentNameOf } from "../kernel/former-names";
import { stringArgument, wrongType } from "../kernel/natives/arguments";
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
import {
  ordersOf,
  type FieldKind,
  type FieldValue,
  type ListAction,
  type ListField,
  type ListRow,
  type ListSpec,
} from "./list-content.svelte";

type Properties = ReadonlyMap<string, LispValue>;

interface RowOptions {
  fields: readonly ListField[];
  open: LispValue;
}

const optionNames = [":fields", ":sort", ":open", ":actions"];

export function listOfLisp(
  editor: Editor,
  rows: LispValue,
  options: Properties,
): Omit<ListSpec, "title"> {
  refuseUnknownOptions(options);
  const fields = fieldsOfLisp(options.get(":fields") ?? null);
  const open = options.get(":open") ?? null;
  if (open !== null) refuseWhatCannotBeCalled(open);
  return {
    rows: async () => rowsOfLisp(editor, await rowsByNow(editor, rows), { fields, open }),
    fields,
    sortedBy: sortedByOfLisp(options.get(":sort") ?? null, fields),
    actions: actionsOfLisp(editor, options.get(":actions") ?? null),
  };
}

function refuseUnknownOptions(options: Properties): void {
  const unknown = [...options.keys()].find((name) => !optionNames.includes(name));
  if (unknown !== undefined) throw new LispError("error", `show-list has no option ${unknown}`);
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

function actionsOfLisp(editor: Editor, actions: LispValue): ListAction[] {
  return listToArray(actions).map((action) => {
    const [first = null, callee = null] = listToArray(action);
    const label = stringArgument(first);
    refuseWhatCannotBeCalled(callee);
    return {
      label,
      run: (marked) => call(editor, callee, [list(...marked.map(({ title }) => title))]),
    };
  });
}

async function rowsByNow(editor: Editor, rows: LispValue): Promise<LispValue> {
  return canBeCalled(rows) ? editor.callFunction(rows, []) : rows;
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
  if (canBeCalled(action)) return () => call(editor, action);
  const command = nameOf(properties.get(":command"));
  if (command !== undefined) return () => editor.runCommand(command, undefined, "list");
  return undefined;
}

function openingOf(editor: Editor, open: LispValue, title: string): (() => unknown) | undefined {
  return open === null ? undefined : () => call(editor, open, [title]);
}

function call(editor: Editor, callee: LispValue, args?: readonly LispValue[]): Promise<unknown> {
  if (isSymbol(callee) && isCommand(editor, callee.name))
    return editor.runCommand(callee.name, args, "list");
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

import type { Editor } from "../kernel/contract";
import {
  isLispFunction,
  isSymbol,
  listToArray,
  type LispFunction,
  type LispValue,
} from "../lisp/values";
import type { ListRow } from "./list-content.svelte";

export function rowsOfLisp(editor: Editor, rows: LispValue): ListRow[] {
  return listToArray(rows).map((row) => rowOfProperties(editor, propertiesOf(row)));
}

function rowOfProperties(editor: Editor, properties: Map<string, LispValue>): ListRow {
  return {
    title: textOf(properties.get(":title")) ?? "",
    detail: textOf(properties.get(":detail")),
    keys: textOf(properties.get(":keys")),
    run: actionOf(editor, properties),
  };
}

function actionOf(editor: Editor, properties: Map<string, LispValue>): (() => unknown) | undefined {
  const action = properties.get(":action");
  if (isLispFunction(action)) return () => editor.lisp.call(action as LispFunction, []);
  const command = nameOf(properties.get(":command"));
  if (command !== undefined) return () => editor.runCommand(command, undefined, "list");
  return undefined;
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

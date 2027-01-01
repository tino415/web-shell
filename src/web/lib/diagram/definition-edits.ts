import { printValue, type ParameterKind, type SyntaxNode, type SyntaxTree } from "../lisp";
import type { TextPatch } from "../text/contract";
import type { Definition, DefinitionParameter, OptionField, TextField } from "./diagram";
import { insertion } from "./patches";
import { insertAfter } from "./step-edits";
import { columnOf, removal } from "./text-layout";

export function addDefinition(tree: SyntaxTree, formText: string): TextPatch[] {
  const source = tree.source;
  const separator =
    source.trim() === ""
      ? ""
      : source.endsWith("\n\n")
        ? ""
        : source.endsWith("\n")
          ? "\n"
          : "\n\n";
  return [insertion(source.length, `${separator}${formText}\n`)];
}

export function newCommandText(name: string, doc: string): string {
  return `(defcommand ${name} ()\n  ${printValue(doc)})`;
}

export function renameDefinition(
  _tree: SyntaxTree,
  definition: Definition,
  name: string,
): TextPatch[] {
  return [{ from: definition.name.start, to: definition.name.end, insert: name }];
}

export function setDoc(tree: SyntaxTree, definition: Definition, doc: string): TextPatch[] {
  if (definition.doc) return replaceOrRemove(tree, definition.doc, definition.doc, doc);
  if (doc === "") return [];
  return [insertInHeader(tree, definition, definition.parameterList, printValue(doc))];
}

export type DefinitionOption = "label" | "category";

export function setOption(
  tree: SyntaxTree,
  definition: Definition,
  option: DefinitionOption,
  value: string,
): TextPatch[] {
  if (definition.head !== "defcommand")
    throw new Error("Only a defcommand has a label and a category");
  const existing = definition[option];
  if (existing) return replaceOrRemove(tree, existing, wholeOption(existing), value);
  if (value === "") return [];
  const previous =
    option === "category" && definition.label
      ? nodeAt(definition, definition.label.end)
      : definition.doc
        ? nodeAt(definition, definition.doc.end)
        : definition.parameterList;
  return [insertInHeader(tree, definition, previous, `:${option} ${printValue(value)}`)];
}

export interface NewParameter {
  name: string;
  kind: ParameterKind;
  prompt?: string;
}

export function addParameter(
  _tree: SyntaxTree,
  definition: Definition,
  parameter: NewParameter,
): TextPatch[] {
  const prompt = parameter.prompt ? ` ${printValue(parameter.prompt)}` : "";
  const text =
    definition.head === "defcommand"
      ? `(${parameter.name} ${parameter.kind}${prompt})`
      : parameter.name;
  const list = definition.parameterList;
  if (list.kind !== "list") return [{ from: list.start, to: list.end, insert: `(${text})` }];
  const last = list.children.at(-1);
  return [last ? insertion(last.end, ` ${text}`) : insertion(list.end - 1, text)];
}

export function removeParameter(
  _tree: SyntaxTree,
  definition: Definition,
  parameter: DefinitionParameter,
): TextPatch[] {
  const list = definition.parameterList;
  if (list.kind !== "list") return [];
  const index = list.children.findIndex((child) => child.start === parameter.start);
  const child = list.children[index];
  if (!child) return [];
  const previous = list.children[index - 1];
  const next = list.children[index + 1];
  if (previous) return [{ from: previous.end, to: child.end, insert: "" }];
  return [{ from: child.start, to: next ? next.start : child.end, insert: "" }];
}

function replaceOrRemove(
  tree: SyntaxTree,
  field: TextField,
  whole: { start: number; end: number },
  value: string,
): TextPatch[] {
  if (value === "") return [removal(tree, whole)];
  return [{ from: field.start, to: field.end, insert: printValue(value) }];
}

function wholeOption(option: OptionField): { start: number; end: number } {
  return { start: option.keyword.start, end: option.end };
}

function insertInHeader(
  tree: SyntaxTree,
  definition: Definition,
  previous: SyntaxNode,
  text: string,
): TextPatch {
  const index = definition.node.children.indexOf(previous);
  const next = definition.node.children[index + 1];
  return insertAfter(tree, previous, next, text, columnOf(tree.source, definition.start) + 2);
}

function nodeAt(definition: Definition, end: number): SyntaxNode {
  return definition.node.children.find((child) => child.end === end) as SyntaxNode;
}

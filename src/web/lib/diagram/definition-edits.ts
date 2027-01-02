import { printValue, type ParameterKind, type SyntaxNode, type SyntaxTree } from "../lisp";
import { nameAsWords } from "../lisp/shown-name";
import type { TextPatch } from "../text/contract";
import type { Definition, DefinitionParameter, TextField } from "./diagram";
import { nodesWithin } from "./nodes";
import { insertion } from "./patches";
import { insertAfter } from "./step-edits";
import { columnOf, removal, whitespaceEndAfter } from "./text-layout";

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

export function newCommandText(name: string): string {
  return `(defcommand ${name} ())`;
}

export function renameDefinition(
  _tree: SyntaxTree,
  definition: Definition,
  name: string,
): TextPatch[] {
  return [{ from: definition.name.start, to: definition.name.end, insert: name }];
}

export function renameCommand(
  tree: SyntaxTree,
  { name: { text: before }, button }: Definition,
  name: string,
): TextPatch[] {
  const wordsOnTheButton =
    button?.text === nameAsWords(before)
      ? [{ from: button.start, to: button.end, insert: printValue(nameAsWords(name)) }]
      : [];
  return [...renameEverywhere(tree, before, name), ...wordsOnTheButton];
}

export function renameEverywhere(tree: SyntaxTree, before: string, name: string): TextPatch[] {
  return tree.forms
    .flatMap(nodesWithin)
    .filter((node) => node.kind === "symbol" && node.name === before)
    .map(({ start, end }) => ({ from: start, to: end, insert: name }));
}

export function setDoc(tree: SyntaxTree, definition: Definition, doc: string): TextPatch[] {
  if (definition.doc) return replaceOrRemove(tree, definition.doc, definition.doc, doc);
  if (doc === "") return [];
  return [insertInHeader(tree, definition, definition.parameterList, printValue(doc))];
}

export interface NewParameter {
  name: string;
  kind: ParameterKind;
  prompt?: string;
  choices?: readonly string[];
}

export function addParameter(
  _tree: SyntaxTree,
  definition: Definition,
  parameter: NewParameter,
): TextPatch[] {
  const text = definition.head === "defcommand" ? prompted(parameter) : parameter.name;
  const list = definition.parameterList;
  if (list.kind !== "list") return [{ from: list.start, to: list.end, insert: `(${text})` }];
  const marker = list.children.find(isMarker);
  if (marker) return [insertion(marker.start, `${text} `)];
  const last = list.children.at(-1);
  return [last ? insertion(last.end, ` ${text}`) : insertion(list.end - 1, text)];
}

function prompted({ name, kind, prompt, choices = [] }: NewParameter): string {
  const words = [...(prompt ? [prompt] : []), ...choices];
  return `(${[name, kind, ...words.map(printValue)].join(" ")})`;
}

function isMarker(node: SyntaxNode | undefined): boolean {
  return node?.kind === "symbol" && (node.name === "&optional" || node.name === "&rest");
}

export function removeParameter(
  tree: SyntaxTree,
  definition: Definition,
  parameter: DefinitionParameter,
): TextPatch[] {
  const list = definition.parameterList;
  if (list.kind !== "list") return [];
  const index = list.children.findIndex((child) => child.start === parameter.start);
  const child = list.children[index];
  if (!child) return [];
  const next = list.children[index + 1];
  const markerHoldsNothingElse = isMarker(list.children[index - 1]) && (!next || isMarker(next));
  const first = markerHoldsNothingElse ? index - 1 : index;
  const { start } = list.children[first] as SyntaxNode;
  if (first > 0) return [removal(tree, { start, end: child.end })];
  return [{ from: start, to: whitespaceEndAfter(tree.source, child.end), insert: "" }];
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

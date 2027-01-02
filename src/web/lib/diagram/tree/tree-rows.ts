import type { SyntaxNode } from "../../lisp";
import {
  spanKey,
  type Body,
  type Definition,
  type DefinitionParameter,
  type DiagramItem,
  type Section,
  type Slot,
  type Step,
  type UnreadableText,
} from "../diagram";
import { shownSectionLabel } from "../section-label";

export type Folded = Readonly<Record<string, boolean>>;

export interface Fold {
  key: string;
  folded: boolean;
}

type Entry = { key: string; text: string } & (
  | { kind: "definition"; definition: Definition }
  | { kind: "on-key-row"; definition: Definition }
  | { kind: "doc"; definition: Definition }
  | { kind: "parameter"; definition: Definition; parameter: DefinitionParameter }
  | { kind: "step"; step: Step }
  | { kind: "slot"; slot: Slot }
  | { kind: "section"; step: Step; section: Section }
  | { kind: "raw"; node: SyntaxNode }
  | { kind: "add"; body: Body }
  | { kind: "unreadable"; part: UnreadableText }
);

export type TreeRow = Entry & { depth: number; fold: Fold | undefined };

export type LineRow = Exclude<TreeRow, { kind: "unreadable" }>;

export type TreeRowKind = TreeRow["kind"];

interface Outline {
  entry: Entry;
  children: Outline[];
  foldBy?: string;
}

type IsOnTheKeyRow = (definition: Definition) => boolean;

export function treeRows(
  items: DiagramItem[],
  folded: Folded,
  isOnTheKeyRow: IsOnTheKeyRow = () => false,
): TreeRow[] {
  return items
    .map((item) => itemOutline(item, isOnTheKeyRow))
    .flatMap((outline) => flatten(outline, 0, folded));
}

export function canAddTo(body: Body): boolean {
  return body.limit === undefined || body.steps.length < body.limit;
}

function flatten(outline: Outline, depth: number, folded: Folded): TreeRow[] {
  const fold =
    outline.children.length > 0 && outline.foldBy
      ? { key: outline.foldBy, folded: folded[outline.foldBy] ?? false }
      : undefined;
  const row: TreeRow = { ...outline.entry, depth, fold };
  if (fold?.folded) return [row];
  return [row, ...outline.children.flatMap((child) => flatten(child, depth + 1, folded))];
}

function itemOutline(item: DiagramItem, isOnTheKeyRow: IsOnTheKeyRow): Outline {
  switch (item.type) {
    case "definition":
      return definitionOutline(item.definition, isOnTheKeyRow(item.definition));
    case "step":
      return stepOutline(item.step);
    case "unreadable":
      return unreadableOutline(item.part);
  }
}

function unreadableOutline(part: UnreadableText): Outline {
  return leaf({ kind: "unreadable", key: `unreadable:${spanKey(part)}`, text: part.text, part });
}

function definitionOutline(definition: Definition, isOnTheKeyRow: boolean): Outline {
  const key = `definition:${spanKey(definition)}`;
  const onKeyRow: Outline[] = isOnTheKeyRow
    ? [leaf({ kind: "on-key-row", key: `on-key-row:${key}`, text: "On the key row", definition })]
    : [];
  const doc: Outline[] = definition.doc
    ? [leaf({ kind: "doc", key: `doc:${key}`, text: `"${definition.doc.text}"`, definition })]
    : [];
  const parameters = definition.parameters.map((parameter) =>
    leaf({
      kind: "parameter",
      key: `parameter:${spanKey(parameter)}`,
      text: parameter.kind ? `${parameter.name} ${parameter.kind}` : parameter.name,
      definition,
      parameter,
    }),
  );
  return {
    entry: {
      kind: "definition",
      key,
      text: `${definition.head} ${definition.name.text}`,
      definition,
    },
    children: [
      ...onKeyRow,
      ...doc,
      ...parameters,
      ...bodyOutlines(definition.body, key, definition.name.text),
    ],
    foldBy: spanKey(definition),
  };
}

function bodyOutlines(body: Body, parentKey: string, owner: string): Outline[] {
  const steps = body.steps.map(stepOutline);
  if (!canAddTo(body)) return steps;
  const add = leaf({ kind: "add", key: `add:${parentKey}`, text: `Add step to ${owner}`, body });
  return [...steps, add];
}

function stepOutline(step: Step): Outline {
  return {
    entry: { kind: "step", key: `step:${spanKey(step)}`, text: lispSpellingOf(step), step },
    children: stepChildren(step),
    foldBy: spanKey(step),
  };
}

function stepChildren(step: Step): Outline[] {
  if (step.type === "text") return rawChildren(step.node, sourceOf(step));
  return [
    ...step.slots.map(slotOutline),
    ...step.sections.flatMap((section, index) => sectionOutlines(step, section, index)),
  ];
}

function sectionOutlines(step: Step, section: Section, index: number): Outline[] {
  const key = `section:${spanKey(step)}:${index}`;
  const label = shownSectionLabel(step, section);
  const contents = [
    ...section.slots.map(slotOutline),
    ...bodyOutlines(section.body, key, label || step.head),
  ];
  if (label === "") return contents;
  return [
    {
      entry: { kind: "section", key, text: label, step, section },
      children: contents,
      foldBy: sectionFoldKey(step, index),
    },
  ];
}

function sectionFoldKey(step: Step, index: number): string {
  return `${spanKey(step)}:${index}`;
}

function slotOutline(slot: Slot): Outline {
  const name = slot.parameter?.name ?? slot.label;
  const children = slot.call ? stepChildren(slot.call) : [];
  const value = slot.call ? callText(lispSpellingOf(slot.call), children) : slot.text;
  return {
    entry: {
      kind: "slot",
      key: `slot:${spanKey(slot)}`,
      text: name ? `${name} = ${value}` : value,
      slot,
    },
    children,
    foldBy: spanKey(slot),
  };
}

function lispSpellingOf(step: Step): string {
  return step.type === "call" ? step.head : step.title;
}

function callText(title: string, children: Outline[]): string {
  return children.length === 0 ? `(${title})` : title;
}

type SourceOf = (node: SyntaxNode) => string;

function sourceOf(step: Step): SourceOf {
  return (node) => step.text.slice(node.start - step.start, node.end - step.start);
}

function rawChildren(node: SyntaxNode, source: SourceOf): Outline[] {
  if (node.kind !== "list") return [];
  const [head, ...rest] = node.children;
  const shown = head?.kind === "symbol" ? rest : node.children;
  const children = shown.map((child) => rawOutline(child, source));
  return node.dottedTail ? [...children, rawOutline(node.dottedTail, source, ". ")] : children;
}

function rawOutline(node: SyntaxNode, source: SourceOf, prefix = ""): Outline {
  const children = rawChildren(node, source);
  return {
    entry: {
      kind: "raw",
      key: `raw:${spanKey(node)}`,
      text: prefix + rawText(node, children, source),
      node,
    },
    children,
    foldBy: spanKey(node),
  };
}

function rawText(node: SyntaxNode, children: Outline[], source: SourceOf): string {
  if (node.kind !== "list") return source(node);
  const head = node.children[0];
  if (head?.kind === "symbol") return callText(head.name, children);
  return node.children.length === 0 ? "()" : "( )";
}

function leaf(entry: Entry): Outline {
  return { entry, children: [] };
}

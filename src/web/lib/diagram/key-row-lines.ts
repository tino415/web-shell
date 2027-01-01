import { intern, printValue, type SyntaxNode, type SyntaxTree } from "../lisp";
import type { TextPatch } from "../text/contract";
import { addDefinition } from "./definition-edits";
import { removalOfAll } from "./text-layout";

const KEY_ROW = "touch-row";

export function putOnTheKeyRow(tree: SyntaxTree, name: string): TextPatch[] {
  return addDefinition(tree, `(add-to-list '${KEY_ROW} '${printValue(intern(name))})`);
}

export function takeOffTheKeyRow(tree: SyntaxTree, name: string): TextPatch[] {
  return removalOfAll(tree, keyRowLinesOf(tree, name));
}

export function keyRowLinesOf(tree: SyntaxTree, name: string): SyntaxNode[] {
  return tree.forms.filter((form) => nameOnTheKeyRow(form) === name);
}

export function namesOnTheKeyRow(tree: SyntaxTree): Set<string> {
  return new Set(tree.forms.flatMap((form) => nameOnTheKeyRow(form) ?? []));
}

function nameOnTheKeyRow(form: SyntaxNode): string | undefined {
  if (form.kind !== "list" || form.dottedTail || form.children.length > 4) return undefined;
  const [head, list, element] = form.children;
  const adds = head?.kind === "symbol" && head.name === "add-to-list";
  return adds && quotedName(list) === KEY_ROW ? quotedName(element) : undefined;
}

function quotedName(node: SyntaxNode | undefined): string | undefined {
  if (node?.kind !== "prefix" || node.prefix !== "quote") return undefined;
  return node.target.kind === "symbol" ? node.target.name : undefined;
}

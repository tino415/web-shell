import { readSource, type PartialTree, type SyntaxNode } from "../lisp";
import { userError } from "../text/target";
import { nodesWithin } from "./nodes";
import { lineNumberAt } from "./text-layout";

const CONSTANTS = new Set(["nil", "t"]);

export function oneName(answer: string, refusal: string): string {
  const word = answer.trim();
  if (!isName(word)) throw userError(refusal);
  return word;
}

export function nameFromWords(words: string): string {
  const name = words
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{Nd}]+/gu, "-")
    .replace(/^-|-$/g, "");
  if (name === "") throw userError("A name needs a letter or a digit");
  if (!isName(name)) throw userError(`${name} cannot be a name`);
  return name;
}

export function linesNaming(tree: PartialTree, name: string): number[] {
  const starts = [...startsInTheForms(tree, name), ...startsInTheUnreadable(tree, name)];
  return [...new Set(starts.sort((a, b) => a - b).map((at) => lineNumberAt(tree.source, at)))];
}

function startsInTheForms(tree: PartialTree, name: string): number[] {
  return tree.forms
    .flatMap(nodesWithin)
    .filter((node) => node.kind === "symbol" && node.name === name)
    .map(({ start }) => start);
}

function startsInTheUnreadable({ source, unreadable }: PartialTree, name: string): number[] {
  return unreadable.flatMap((part) =>
    [...source.slice(part.start, part.end).matchAll(/[^\s()"';]+/g)]
      .filter(([word]) => word === name)
      .map(({ index }) => part.start + index),
  );
}

function isName(word: string): boolean {
  if (!/^[^\s()"';\\:&][^\s()"';\\]*$/.test(word)) return false;
  const [node, ...others] = nodesOf(word);
  return node?.kind === "symbol" && others.length === 0 && !CONSTANTS.has(node.name);
}

function nodesOf(word: string): SyntaxNode[] {
  try {
    return readSource(word).forms;
  } catch {
    return [];
  }
}

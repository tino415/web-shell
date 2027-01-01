import { readSource, type SyntaxNode, type SyntaxTree } from "../lisp";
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

export function linesNaming(tree: SyntaxTree, name: string): number[] {
  const symbols = tree.forms
    .flatMap(nodesWithin)
    .filter((node) => node.kind === "symbol" && node.name === name);
  return [...new Set(symbols.map(({ start }) => lineNumberAt(tree.source, start)))];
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

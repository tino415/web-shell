import { isDelimiter } from "../lisp";
import type { TextPatch } from "../text/contract";

export function keepingWordsApart(source: string, patch: TextPatch): TextPatch {
  const { from, to, insert } = patch;
  if (insert === "") return patch;
  const before = spaceBetween(source[from - 1], insert[0]);
  const after = spaceBetween(insert.at(-1), source[to]);
  return { from, to, insert: before + insert + after };
}

function spaceBetween(left: string | undefined, right: string | undefined): string {
  return isDelimiter(left) || isDelimiter(right) ? "" : " ";
}

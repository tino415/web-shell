import { quoteWord } from "../../../shared/shell";

export function newFolderLine(path: string): string {
  return `mkdir -- ${quoteWord(path)}`;
}

export function renameLine(from: string, to: string): string {
  return `mv -nT -- ${quoteWord(from)} ${quoteWord(to)}`;
}

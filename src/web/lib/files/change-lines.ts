import { quoteWord } from "../../../shared/shell";

export function newFolderLine(path: string): string {
  return `mkdir -- ${quoteWord(path)}`;
}

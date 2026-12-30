import type { BrowsedEntry } from "../../../shared/files";
import { quoteWord } from "../../../shared/shell";

export function newFolderLine(path: string): string {
  return `mkdir -- ${quoteWord(path)}`;
}

export function renameLine(from: string, to: string): string {
  return `mv -nT -- ${quoteWord(from)} ${quoteWord(to)}`;
}

export function deleteLine(path: string, entry: BrowsedEntry): string {
  return `rm ${isRealFolder(entry) ? "-rf" : "-f"} -- ${quoteWord(path)}`;
}

export function isRealFolder({ kind, isLink }: BrowsedEntry): boolean {
  return kind === "directory" && !isLink;
}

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

export function moveLine(paths: readonly string[], into: string): string {
  return `mv -n -t ${quoteWord(into)} -- ${quoteWords(paths)}`;
}

export function copyLine(paths: readonly string[], into: string): string {
  return `cp -a -n -t ${quoteWord(into)} -- ${quoteWords(paths)}`;
}

export function deleteSeveralLine(
  filesAndLinks: readonly string[],
  realFolders: readonly string[],
): string {
  return [
    ...(filesAndLinks.length > 0 ? [`rm -f -- ${quoteWords(filesAndLinks)}`] : []),
    ...(realFolders.length > 0 ? [`rm -rf -- ${quoteWords(realFolders)}`] : []),
  ].join("; ");
}

function quoteWords(words: readonly string[]): string {
  return words.map(quoteWord).join(" ");
}

export function isRealFolder({ kind, isLink }: BrowsedEntry): boolean {
  return kind === "directory" && !isLink;
}

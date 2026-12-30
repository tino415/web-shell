import type { BrowsedEntry } from "../../../shared/files";

export interface FolderToNameIn {
  entries: readonly BrowsedEntry[];
  showsHidden: boolean;
}

export interface NameCheck {
  name: string;
  usable: boolean;
  why?: string;
}

export function checkName(typed: string, folder: FolderToNameIn): NameCheck {
  const name = typed.trim();
  if (name === "") return { usable: false, name };
  const why = whyNotAName(name) ?? whyTaken(name, folder);
  return why === undefined ? { usable: true, name } : { usable: false, name, why };
}

export function alreadyHere(name: string, { showsHidden }: { showsHidden: boolean }): string {
  const isOutOfSight = name.startsWith(".") && !showsHidden;
  return `“${name}” is already here${isOutOfSight ? ", among the hidden ones" : ""}. Nothing is overwritten.`;
}

export function openWithUnsavedText(name: string): string {
  return `“${name}” is open with unsaved text. Save or close it first.`;
}

const longestNameInBytes = 255;

function whyNotAName(name: string): string | undefined {
  if (name.includes("/")) return "A name cannot hold a “/”.";
  if (name === "." || name === "..") return `“${name}” cannot be a name.`;
  if (new TextEncoder().encode(name).length > longestNameInBytes) return "This name is too long.";
  return undefined;
}

function whyTaken(name: string, folder: FolderToNameIn): string | undefined {
  const isTaken = folder.entries.some((entry) => entry.name === name);
  return isTaken ? alreadyHere(name, folder) : undefined;
}

import type { BrowsedEntry } from "../../../shared/files";
import { isInside } from "../machine/paths";
import { couldNotBeRead } from "./change-failures";
import { childOf } from "./crumbs";
import { areAlreadyHere, cannotGoIntoItself, inThisFolderAlready } from "./several-sentences";
import { leftToTheShell } from "./unchangeable";

export interface CarriedFrom {
  folder: string;
  names: readonly string[];
}

export interface FolderToGoTo {
  path: string;
  showsHidden: boolean;
  entries: readonly BrowsedEntry[] | "unread";
}

export function whyNotHere(
  { folder, names }: CarriedFrom,
  { path, showsHidden, entries }: FolderToGoTo,
): string | undefined {
  if (path === folder) return inThisFolderAlready(names.length);
  const around = names.find((name) => isInside(path, childOf(folder, name)));
  if (around !== undefined) return cannotGoIntoItself(around);
  if (path === "/") return leftToTheShell;
  if (entries === "unread") return couldNotBeRead.heading;
  const here = new Set(entries.map(({ name }) => name));
  return whyTaken(
    names.filter((name) => here.has(name)),
    showsHidden,
  );
}

export function whyTaken(taken: readonly string[], showsHidden: boolean): string | undefined {
  const [first, ...others] = taken;
  return first === undefined ? undefined : areAlreadyHere([first, ...others], { showsHidden });
}

import { isInside } from "../machine/paths";
import { parentOf } from "./crumbs";

export interface InUseOnMachine {
  home: string | undefined;
  shellDirectories: readonly string[];
}

const unreadableByte = "�";

export function whyUnchangeable(
  path: string,
  { home, shellDirectories }: InUseOnMachine,
): string | undefined {
  if (home !== undefined && isInside(home, path)) return "Your home folder is in here.";
  if (shellDirectories.some((directory) => isInside(directory, path)))
    return "A shell is in this folder. Leave it with cd first.";
  if (parentOf(path) === "/") return "Entries right under / are left to the shell.";
  if (path.includes(unreadableByte)) return "This name is not readable text. Use the shell.";
  return undefined;
}

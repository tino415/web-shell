import type { MachineClient } from "../machine/client";
import { expandFileName } from "./file-paths";
import { homeFolderOf } from "./home-folder";

export async function resolvePathFrom(
  machine: MachineClient,
  directory: string,
  path: string,
): Promise<string> {
  const start = path.startsWith("/") ? path : directory;
  const home = [path, start].some(startsAtHome) ? await homeFolderOf(machine)() : "/";
  return expandFileName(path, directory, home);
}

export function startsAtHome(path: string): boolean {
  return path === "~" || path.startsWith("~/");
}

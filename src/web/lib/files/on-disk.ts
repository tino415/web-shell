import type { DirectoryReading } from "../../../shared/files";
import type { WhereNow } from "../text/file-commands";
import { childOf } from "./crumbs";

export interface Disk {
  browse(targetId: string, path: string): Promise<DirectoryReading>;
}

export async function isThere(disk: Disk, targetId: string, path: string): Promise<boolean> {
  const reading = await readingOf(disk, targetId, path);
  return reading.opened || reading.reason !== "missing";
}

export function whetherStillThere(disk: Disk, targetId: string): WhereNow {
  return async (path) => {
    const isStillThere = await isThere(disk, targetId, path).catch(() => true);
    return isStillThere ? { path } : "gone";
  };
}

export async function readingOf(
  disk: Disk,
  targetId: string,
  path: string,
): Promise<DirectoryReading> {
  const reading = await disk.browse(targetId, path);
  if (!reading.opened && reading.reason === "notConnected")
    throw new Error("the machine is not connected");
  return reading;
}

export async function namesThere(
  disk: Disk,
  targetId: string,
  folder: string,
  names: readonly string[],
): Promise<Set<string>> {
  const reading = await readingOf(disk, targetId, folder);
  if (reading.opened) return namesIn(disk, targetId, folder, names, reading);
  if (reading.reason === "denied") throw new Error("the folder cannot be read");
  return new Set();
}

export async function namesIn(
  disk: Disk,
  targetId: string,
  folder: string,
  names: readonly string[],
  { entries, truncated }: Extract<DirectoryReading, { opened: true }>,
): Promise<Set<string>> {
  const listed = new Set(entries.map(({ name }) => name));
  const here = new Set(names.filter((name) => listed.has(name)));
  if (!truncated) return here;
  for (const name of names) {
    if (!here.has(name) && (await isThere(disk, targetId, childOf(folder, name)))) here.add(name);
  }
  return here;
}

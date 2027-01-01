import type { BrowsedEntry, EntryKind, FolderMeasuring } from "../../../shared/files";

const units = ["kB", "MB", "GB", "TB"];

export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  let value = bytes / 1000;
  let unit = 0;
  while (Math.round(value) >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  const oneDecimal = Math.round(value * 10) / 10;
  return `${oneDecimal < 10 ? oneDecimal.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

export function formatModified(modifiedAt: number, now: number, locale?: string): string {
  return new Intl.DateTimeFormat(locale, shownParts(new Date(modifiedAt), new Date(now))).format(
    modifiedAt,
  );
}

function shownParts(modified: Date, now: Date): Intl.DateTimeFormatOptions {
  if (modified.toDateString() === now.toDateString()) {
    return { hour: "2-digit", minute: "2-digit" };
  }
  if (modified.getFullYear() === now.getFullYear()) return { day: "numeric", month: "short" };
  return { day: "numeric", month: "short", year: "numeric" };
}

export function metaOf(entry: BrowsedEntry, now: number): string {
  const parts: string[] = [];
  if (entry.isLink) parts.push("link");
  if (entry.kind !== "directory" && entry.size !== null) parts.push(formatSize(entry.size));
  if (entry.modifiedAt !== null) parts.push(formatModified(entry.modifiedAt, now));
  return parts.join(" · ");
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function byFoldersFirst(a: BrowsedEntry, b: BrowsedEntry): number {
  const aIsFolder = a.kind === "directory";
  const bIsFolder = b.kind === "directory";
  if (aIsFolder !== bIsFolder) return aIsFolder ? -1 : 1;
  return byName.compare(a.name, b.name);
}

const plainWords: Record<EntryKind, string> = {
  directory: "folder",
  file: "file",
  other: "other",
};

const linkWords: Record<EntryKind, string> = {
  directory: "link to a folder",
  file: "link to a file",
  other: "link",
};

export function kindWords(entry: BrowsedEntry): string {
  return (entry.isLink ? linkWords : plainWords)[entry.kind];
}

export const notCounted = "What is in it could not be counted.";

export function holdsWords(measuring: FolderMeasuring): string {
  if (!measuring.measured) return notCounted;
  const { files, folders, whole } = measuring;
  if (files === 0 && folders === 0) return whole ? "It is empty." : notCounted;
  const amount = amountWords(measuring);
  return whole ? `${amount}.` : `At least ${amount}. Not all of it could be counted.`;
}

export interface Amount {
  files: number;
  folders: number;
  bytes: number;
}

export function amountWords({ files, folders, bytes }: Amount): string {
  return `${countOf(files, "file")}${inFolders(folders)}, ${formatSize(bytes)}`;
}

function inFolders(folders: number): string {
  return folders === 0 ? "" : ` in ${countOf(folders, "folder")}`;
}

const grouped = new Intl.NumberFormat("en");

export function countOf(count: number, thing: string): string {
  return `${grouped.format(count)} ${thing}${count === 1 ? "" : "s"}`;
}

import type { BrowsedEntry } from "../../../shared/files";
import type { OpenFile } from "../text/file-commands";
import { countOf, formatModified, formatSize } from "./entry-format";

export function thingToDelete({ kind, isLink }: BrowsedEntry): "link" | "folder" | "file" {
  if (isLink) return "link";
  return kind === "directory" ? "folder" : "file";
}

export function whatGoes(entry: BrowsedEntry, now: number): string {
  if (entry.isLink) return "Only the link goes. What it points to stays.";
  const { size, modifiedAt } = entry;
  const parts = [
    size !== null && formatSize(size),
    modifiedAt !== null && `changed ${formatModified(modifiedAt, now)}`,
  ].filter(Boolean);
  return parts.length === 0 ? "" : `${parts.join(", ")}.`;
}

export function whatHappensInTheEditor(entry: BrowsedEntry, open: readonly OpenFile[]): string {
  if (open.length === 0) return "";
  const unsaved = open.filter((file) => file.hasUnsavedText);
  return entry.kind === "directory"
    ? [whatStaysOpen(unsaved), whatCloses(open.length - unsaved.length, unsaved.length > 0)]
        .filter(Boolean)
        .join(" ")
    : unsaved.length > 0
      ? "It is open with unsaved text. The text stays open in the editor, and Save writes the file back."
      : "It is open in the editor and closes there.";
}

const namesInARow = new Intl.ListFormat("en");

function whatStaysOpen(unsaved: readonly OpenFile[]): string {
  if (unsaved.length === 0) return "";
  const names = namesInARow.format(unsaved.map(({ name }) => `“${name}”`));
  return unsaved.length === 1
    ? `${names} has unsaved text and stays open in the editor.`
    : `${names} have unsaved text and stay open in the editor.`;
}

function whatCloses(count: number, besideUnsaved: boolean): string {
  if (count === 0) return "";
  const closes = count === 1 ? "closes" : "close";
  return besideUnsaved
    ? `${countOf(count, "other open file")} ${closes}.`
    : `${countOf(count, "open file")} in it ${closes} in the editor.`;
}

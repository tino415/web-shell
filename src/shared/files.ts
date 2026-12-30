export type EntryKind = "directory" | "file" | "other";

export interface BrowsedEntry {
  name: string;
  kind: EntryKind;
  isLink: boolean;
  size: number | null;
  modifiedAt: number | null;
}

export type UnopenedReason = "missing" | "notADirectory" | "denied" | "notConnected";

export type DirectoryReading =
  | { opened: true; entries: BrowsedEntry[]; truncated: boolean }
  | { opened: false; reason: UnopenedReason };

export type UnreadReason = "missing" | "notAFile" | "denied" | "notText" | "notConnected";

export type FileReading =
  { read: true; text: string; truncated: boolean } | { read: false; reason: UnreadReason };

export const textReadLimit = 200_000;
export const textWriteLimit = 400_000;

export type FileFailure =
  | "missing"
  | "changed"
  | "exists"
  | "denied"
  | "tooLarge"
  | "notText"
  | "notConnected"
  | "isADirectory"
  | "notAFile";

export interface FileRefusal {
  done: false;
  failure: FileFailure;
}

export type FileStat =
  { done: true; kind: FileKind; size: number; modifiedMs: number } | FileRefusal;
export type FileKind = "file" | "directory" | "other";

export type TextReading = { done: true; text: string; modifiedMs: number } | FileRefusal;

export type ExpectedOnDisk = number | "absent";

export type TextWriting = { done: true; modifiedMs: number } | FileRefusal;

export type DirectoryMaking = { done: true } | FileRefusal;

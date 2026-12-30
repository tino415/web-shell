import type { BrowsedEntry } from "./files";
import type { ExpectedOnDisk, FileKind } from "./text-files";

export interface Machine {
  home: string;
  user: string;
  host: string;
}

export interface FileContent {
  path: string;
  text: string;
  modifiedMs: number;
}

export interface WrittenFile {
  path: string;
  modifiedMs: number;
}

export interface FileOnDisk {
  path: string;
  kind: FileKind;
  size: number;
  modifiedMs: number;
}

export interface FolderListing {
  path: string;
  entries: BrowsedEntry[];
}

export interface ApiRoutes {
  "/api/machine": { request: Record<string, never>; response: Machine };
  "/api/files/list": { request: { path: string }; response: FolderListing };
  "/api/files/stat": { request: { path: string }; response: FileOnDisk };
  "/api/files/read": { request: { path: string }; response: FileContent };
  "/api/files/write": {
    request: { path: string; text: string; expectedModifiedMs?: ExpectedOnDisk };
    response: WrittenFile;
  };
  "/api/files/make-directory": { request: { path: string }; response: { path: string } };
}

export type ApiPath = keyof ApiRoutes;

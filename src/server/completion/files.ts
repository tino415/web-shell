import type { Candidate, CompletionSource } from "../../shared/completion";
import { quoteWord } from "../../shared/shell";
import type { DirectoryEntry } from "../target/target";
import type { LayerRequest } from "./layer";
import { byName, isShownFor, spellPath, splitPath } from "./paths";

export interface FileFilter {
  directoriesOnly?: boolean;
  extensions?: readonly string[];
  within?: string;
}

export interface TypedPath {
  path: string;
  insertPrefix?: string;
}

export async function fileCandidates(
  request: LayerRequest,
  typed: TypedPath,
  filter: FileFilter = {},
): Promise<Candidate[]> {
  const { directory, base } = splitPath(typed.path);
  const entries = await listDirectory(request, listingPath(directory, filter.within));
  return entries
    .filter((entry) => entry.name.startsWith(base) && isShownFor(entry.name, base))
    .filter((entry) => passes(entry, filter))
    .sort(byName((entry) => entry.name))
    .map((entry) =>
      pathCandidate(directory + entry.name, entry.isDirectory, "files", typed.insertPrefix),
    );
}

export function pathCandidate(
  path: string,
  isDirectory: boolean,
  source: CompletionSource,
  insertPrefix = "",
  appendSpaceAfterFile = true,
): Candidate {
  const bare = path.endsWith("/") ? path.slice(0, -1) : path;
  const value = isDirectory ? `${bare}/` : bare;
  return {
    insertText: insertPrefix === "" ? spellPath(value) : quoteWord(insertPrefix + value),
    label: splitPath(bare).base + (isDirectory ? "/" : ""),
    kind: isDirectory ? "directory" : "file",
    source,
    appendSpace: !isDirectory && appendSpaceAfterFile,
  };
}

export function listDirectory(request: LayerRequest, path: string): Promise<DirectoryEntry[]> {
  const { target, sessionId, deadline } = request;
  return deadline.race(target.listDirectory(sessionId, path), []);
}

function listingPath(directory: string, within: string | undefined): string {
  if (within === undefined || within === "" || /^[/~]/.test(directory)) return directory;
  return `${within.replace(/\/+$/, "")}/${directory}`;
}

function passes(entry: DirectoryEntry, filter: FileFilter): boolean {
  if (entry.isDirectory) return true;
  if (filter.directoriesOnly) return false;
  if (filter.extensions === undefined) return true;
  return filter.extensions.some((extension) => entry.name.endsWith(`.${extension}`));
}

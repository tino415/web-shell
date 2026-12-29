import type { Editor } from "../kernel/contract";
import { findMatch, replacementsFrom, type SearchDirection } from "./search";
import type { TextBuffer } from "./text-buffer.svelte";
import { userError } from "./target";

export interface SearchMemory {
  last: string | undefined;
}

export async function isearch(
  editor: Editor,
  text: TextBuffer,
  memory: SearchMemory,
  direction: SearchDirection,
): Promise<void> {
  const input = await editor.minibuffer.read({ prompt: searchPrompt(memory, direction) });
  searchFor(editor, text, memory, input, direction);
}

export function searchFor(
  editor: Editor,
  text: TextBuffer,
  memory: SearchMemory,
  input: string,
  direction: SearchDirection,
): void {
  const query = input === "" ? memory.last : input;
  if (!query) throw userError("No previous search");
  memory.last = query;
  const match = findMatch(text.state, query, text.point, direction);
  if (!match) {
    text.highlight(undefined);
    throw userError(`Search failed: ${query}`);
  }
  text.moveTo(direction === "forward" ? match.to : match.from);
  text.highlight(query);
  if (match.wrapped) editor.message(`Search wrapped: ${query}`);
}

export async function replaceString(editor: Editor, text: TextBuffer): Promise<string> {
  const query = await editor.minibuffer.read({ prompt: "Replace string: " });
  if (query === "") throw userError("Nothing to replace");
  const replacement = await editor.minibuffer.read({
    prompt: `Replace string ${query} with: `,
  });
  return replaceFromPoint(text, query, replacement);
}

export function replaceFromPoint(text: TextBuffer, query: string, replacement: string): string {
  const region = text.markActive ? text.region : undefined;
  const from = region?.from ?? text.point;
  const to = region?.to ?? text.state.doc.length;
  const changes = replacementsFrom(text.state, query, replacement, from, to);
  if (changes.length > 0) text.dispatch({ changes, scrollIntoView: true });
  return `Replaced ${changes.length} occurrence${changes.length === 1 ? "" : "s"}`;
}

function searchPrompt(memory: SearchMemory, direction: SearchDirection): string {
  const name = direction === "forward" ? "Search" : "Search backward";
  return memory.last ? `${name} (default ${memory.last}): ` : `${name}: `;
}

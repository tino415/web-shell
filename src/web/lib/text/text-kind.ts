import type { Buffer, BufferKind, Editor } from "../kernel/contract";
import { isPrintable, type KeyStroke } from "../kernel/keys";
import { LispError } from "../lisp/contract";
import { MachineError, type MachineClient } from "../machine/client";
import type { FileContent } from "../../../shared/protocol";
import { readFile } from "./file-commands";
import { plainKeyOf } from "./plain-keys";
import { createTextBuffer, textContentOf, textKind } from "./text-buffers";

export const savedTextLimit = 200 * 1024;

export interface SavedText {
  name: string;
  mode: string;
  path?: string;
  point: number;
  text?: string;
  modifiedMs?: number;
}

export function textBufferKind(editor: Editor, machine: MachineClient): BufferKind {
  const toldTooLarge = new WeakSet<Buffer>();
  const tellTooLargeOnce = (buffer: Buffer) => {
    if (toldTooLarge.has(buffer)) return;
    toldTooLarge.add(buffer);
    editor.message(`${buffer.name} is too large to keep its unsaved text over a reload`);
  };
  return {
    kind: textKind,
    receiveKey: (buffer, stroke) => receiveKey(editor, buffer, stroke),
    saved: (buffer) => savedText(buffer, tellTooLargeOnce),
    restore: (saved) => restoreText(editor, machine, saved),
  };
}

export function receiveKey(editor: Editor, buffer: Buffer, stroke: KeyStroke): boolean {
  const text = textContentOf(buffer);
  if (!text || buffer.view !== "text") return false;
  if (isPrintable(stroke)) {
    if (buffer.readOnly) return false;
    editor.clearEcho();
    text.insertAtPoint(stroke === "SPC" ? " " : stroke);
    return true;
  }
  const key = plainKeyOf(stroke);
  if (!key || (key.edits && buffer.readOnly)) return false;
  if (key.edits) editor.clearEcho();
  try {
    key.run(text);
  } catch (error) {
    editor.report(error);
  }
  return true;
}

export function savedText(
  buffer: Buffer,
  tellTooLarge: (buffer: Buffer) => void = () => {},
): SavedText | undefined {
  const text = textContentOf(buffer);
  if (!text) return undefined;
  const saved: SavedText = { name: buffer.name, mode: buffer.mode, point: text.point };
  if (buffer.path) saved.path = buffer.path;
  if (!text.modified && buffer.path) return saved;
  const contents = text.fileText();
  if (new TextEncoder().encode(contents).length >= savedTextLimit) {
    tellTooLarge(buffer);
    return saved;
  }
  saved.text = contents;
  if (text.modifiedMs !== undefined) saved.modifiedMs = text.modifiedMs;
  return saved;
}

export async function restoreText(
  editor: Editor,
  machine: MachineClient,
  saved: unknown,
): Promise<Buffer | undefined> {
  if (!isSavedText(saved)) return undefined;
  const { path, text, point, name, mode, modifiedMs } = saved;
  if (!path) return createTextBuffer(editor, { name, mode, text: text ?? "", point });
  const open = editor.bufferVisiting(path);
  if (open) return open;
  const file = await fileOnDisk(editor, machine, path);
  if (file === "directory") return undefined;
  if (!file && text === undefined) return undefined;
  return createTextBuffer(editor, {
    path,
    mode,
    text: text ?? file?.text ?? "",
    savedText: file?.text ?? "",
    modifiedMs: text === undefined ? file?.modifiedMs : modifiedMs,
    point,
  });
}

async function fileOnDisk(
  editor: Editor,
  machine: MachineClient,
  path: string,
): Promise<FileContent | "directory" | undefined> {
  try {
    return await readFile({ editor, machine }, path);
  } catch (error) {
    if (!wasRefusedByTheServer(error)) throw error;
    editor.message(`${path} was not read: ${error.message}`);
    return undefined;
  }
}

function wasRefusedByTheServer(error: unknown): error is Error {
  if (error instanceof MachineError)
    return error.code !== "unreachable" && error.code !== "logged-out";
  return error instanceof LispError && error.condition === "user-error";
}

function isSavedText(value: unknown): value is SavedText {
  if (typeof value !== "object" || value === null) return false;
  const { name, mode, point } = value as Partial<SavedText>;
  return typeof name === "string" && typeof mode === "string" && typeof point === "number";
}

import type { Buffer, Editor } from "../kernel/contract";
import { LispError } from "../lisp/contract";
import { TextBuffer } from "./text-buffer.svelte";

export interface TextTarget {
  editor: Editor;
  buffer: Buffer;
  text: TextBuffer;
}

export function currentTextTarget(editor: Editor): TextTarget {
  const buffer = editor.current;
  if (!buffer || !(buffer.content instanceof TextBuffer)) {
    throw userError("This buffer does not hold text");
  }
  return { editor, buffer, text: buffer.content };
}

export function requireWritable(target: TextTarget): void {
  if (target.buffer.readOnly) throw userError(`Buffer is read-only: ${target.buffer.name}`);
}

export function userError(message: string): LispError {
  return new LispError("user-error", message);
}

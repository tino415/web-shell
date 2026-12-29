import { TextBuffer } from "./text-buffer.svelte";

export function textWithPoint(marked: string): TextBuffer {
  return new TextBuffer(splitAtPoint(marked));
}

export function splitAtPoint(marked: string): { text: string; point: number } {
  return { text: marked.replace("|", ""), point: Math.max(marked.indexOf("|"), 0) };
}

export function showPoint(text: TextBuffer): string {
  const contents = text.text();
  return contents.slice(0, text.point) + "|" + contents.slice(text.point);
}

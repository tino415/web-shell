import { TextBuffer } from "./text-buffer.svelte";

export function textWithPoint(marked: string): TextBuffer {
  const point = marked.indexOf("|");
  return new TextBuffer({ text: marked.replace("|", ""), point: Math.max(point, 0) });
}

export function showPoint(text: TextBuffer): string {
  const contents = text.text();
  return contents.slice(0, text.point) + "|" + contents.slice(text.point);
}

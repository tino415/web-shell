import type { Buffer } from "../kernel/contract";

export const DIAGRAM_VIEW = "diagram";

interface ModePair {
  text: string;
  diagram: string;
}

export const modePairs: readonly ModePair[] = [
  { text: "lisp-mode", diagram: "diagram-mode" },
  { text: "init-file-mode", diagram: "init-diagram-mode" },
];

export function isDiagram(buffer: Buffer): boolean {
  return buffer.view === DIAGRAM_VIEW;
}

export function showAsDiagram(buffer: Buffer): boolean {
  const pair = modePairs.find(({ text, diagram }) => [text, diagram].includes(buffer.mode));
  if (!pair) return false;
  buffer.view = DIAGRAM_VIEW;
  buffer.mode = pair.diagram;
  return true;
}

export function showAsText(buffer: Buffer): void {
  buffer.view = "text";
  buffer.mode = textModeBehind(buffer.mode) ?? buffer.mode;
}

export function textModeBehind(mode: string | undefined): string | undefined {
  return modePairs.find(({ diagram }) => diagram === mode)?.text;
}

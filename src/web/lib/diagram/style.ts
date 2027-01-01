import { isSymbol, type LispValue } from "../lisp";

export type DiagramStyle = "flow" | "blocks" | "tree";

export const DIAGRAM_STYLES: readonly DiagramStyle[] = ["flow", "blocks", "tree"];

export function nextStyle(style: DiagramStyle): DiagramStyle {
  const index = DIAGRAM_STYLES.indexOf(style);
  return DIAGRAM_STYLES[(index + 1) % DIAGRAM_STYLES.length] as DiagramStyle;
}

export function styleOf(value: LispValue): DiagramStyle {
  return isSymbol(value) ? styleNamed(value.name) : "flow";
}

export function styleNamed(name: string | null): DiagramStyle {
  return DIAGRAM_STYLES.find((style) => style === name) ?? "flow";
}

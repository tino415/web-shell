import type { StepType } from "../diagram";

const EDGE_COLORS: Record<StepType, string> = {
  call: "var(--color-accent)",
  set: "var(--color-warn)",
  branch: "var(--color-ok)",
  loop: "var(--color-text)",
  block: "var(--color-muted)",
  text: "var(--color-border)",
};

export function edgeColor(type: StepType): string {
  return EDGE_COLORS[type];
}

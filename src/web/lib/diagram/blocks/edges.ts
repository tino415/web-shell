import type { StepType } from "../diagram";

const EDGE_COLORS: Record<StepType, string> = {
  call: "var(--color-diagram-call)",
  set: "var(--color-diagram-set)",
  branch: "var(--color-diagram-branch)",
  loop: "var(--color-diagram-loop)",
  block: "var(--color-muted)",
  text: "var(--color-muted)",
};

export function edgeColor(type: StepType, inField = false): string {
  return inField && type === "call" ? "var(--color-diagram-nested)" : EDGE_COLORS[type];
}

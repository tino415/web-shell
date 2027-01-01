import type { Section, Step } from "./diagram";

export function shownSectionLabel(step: Step, section: Section): string {
  return section.label === step.head ? "" : section.label;
}

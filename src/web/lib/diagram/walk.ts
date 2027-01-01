import type { Body, Definition, Diagram, Slot, Step } from "./diagram";

export type CallsShownAsSteps = (slots: Slot[]) => Step[];

export function stepsInOrder(diagram: Diagram, callsShown: CallsShownAsSteps): Step[] {
  return topLevelSteps(diagram).flatMap((step) => withInnerSteps(step, callsShown));
}

export function bodiesOf(diagram: Diagram): Body[] {
  return [
    ...diagram.definitions.map((definition) => definition.body),
    ...topLevelSteps(diagram).flatMap(bodiesWithin),
  ];
}

export function definitionAround(diagram: Diagram, position: number): Definition | undefined {
  return diagram.definitions.find(
    (definition) => definition.start <= position && position < definition.end,
  );
}

export function slotsOf(step: Step): Slot[] {
  return [...step.slots, ...step.sections.flatMap((section) => section.slots)];
}

function topLevelSteps(diagram: Diagram): Step[] {
  return diagram.items.flatMap((item) => {
    switch (item.type) {
      case "definition":
        return item.definition.body.steps;
      case "step":
        return [item.step];
      case "unreadable":
        return [];
    }
  });
}

function withInnerSteps(step: Step, callsShown: CallsShownAsSteps): Step[] {
  const inner = [
    ...callsShown(step.slots),
    ...step.sections.flatMap((section) => [...callsShown(section.slots), ...section.body.steps]),
  ];
  return [step, ...inner.flatMap((each) => withInnerSteps(each, callsShown))];
}

function bodiesWithin(step: Step): Body[] {
  const calls = slotsOf(step).flatMap((slot) => (slot.call ? [slot.call] : []));
  const bodies = step.sections.map((section) => section.body);
  return [...bodies, ...[...calls, ...bodies.flatMap((body) => body.steps)].flatMap(bodiesWithin)];
}

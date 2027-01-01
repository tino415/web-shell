import { foldedCallSlots } from "./blocks/nesting";
import { spanKey, type Diagram, type Slot, type Step } from "./diagram";
import type { DiagramStyle } from "./style";
import { treeRows, type Folded } from "./tree/tree-rows";
import { stepsInOrder, type CallsShownAsSteps } from "./walk";

export type OpenedSlots = Readonly<Record<string, boolean>>;

export function stepsShownIn(
  style: DiagramStyle,
  diagram: Diagram,
  opened: OpenedSlots,
  folded: Folded,
): Step[] {
  if (style === "tree") return stepRowsOf(diagram, folded);
  return stepsInOrder(diagram, callsShownIn(style, opened));
}

export function callsShownIn(
  style: Exclude<DiagramStyle, "tree">,
  opened: OpenedSlots,
): CallsShownAsSteps {
  const openable = style === "blocks" ? foldedCallSlots : callSlots;
  return (slots) =>
    openable(slots)
      .filter((slot) => opened[spanKey(slot)])
      .map((slot) => slot.call as Step);
}

function stepRowsOf(diagram: Diagram, folded: Folded): Step[] {
  return treeRows(diagram.items, folded).flatMap((row) => (row.kind === "step" ? [row.step] : []));
}

function callSlots(slots: Slot[]): Slot[] {
  return slots.filter((slot) => slot.call);
}

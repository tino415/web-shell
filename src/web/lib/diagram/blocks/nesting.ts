import type { Slot, Step } from "../diagram";

export const IN_PLACE_DEPTH = 3;

export type CallSlot = Slot & { call: Step };

export function drawnInPlace(slot: Slot, depth: number): slot is CallSlot {
  return (
    slot.call !== undefined &&
    depth <= IN_PLACE_DEPTH &&
    slot.call.type !== "text" &&
    slot.call.sections.length === 0
  );
}

export function foldedCallSlots(slots: Slot[], depth = 1): CallSlot[] {
  return slots.flatMap((slot) => {
    if (drawnInPlace(slot, depth)) return foldedCallSlots(slot.call.slots, depth + 1);
    return slot.call ? [slot as CallSlot] : [];
  });
}

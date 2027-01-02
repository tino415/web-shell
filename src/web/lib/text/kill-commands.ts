import type { KillRing } from "../kernel/contract";
import { wordBackward, wordForward } from "./motion";
import type { TextBuffer } from "./text-buffer.svelte";
import { userError } from "./target";

type KillDirection = "append" | "prepend";

export function killLine(text: TextBuffer, ring: KillRing): void {
  const point = text.point;
  const line = text.state.doc.lineAt(point);
  const rest = text.slice(point, line.to);
  const throughNewline = /^\s*$/.test(rest) && line.to < text.state.doc.length;
  const to = throughNewline ? line.to + 1 : line.to;
  if (to === point) throw userError("End of buffer");
  killRange(text, ring, point, to, "append");
}

export function killWord(text: TextBuffer, ring: KillRing): void {
  killRange(text, ring, text.point, wordForward(text.state, text.point), "append");
}

export function backwardKillWord(text: TextBuffer, ring: KillRing): void {
  killRange(text, ring, wordBackward(text.state, text.point), text.point, "prepend");
}

export function killRegion(text: TextBuffer, ring: KillRing): void {
  const region = requireRegion(text);
  if (region.from === region.to) text.deactivateMark();
  else killRange(text, ring, region.from, region.to, "append");
}

export function killRingSave(text: TextBuffer, ring: KillRing): void {
  const region = requireRegion(text);
  if (region.from < region.to) ring.push(text.slice(region.from, region.to));
  text.deactivateMark();
}

export function yank(text: TextBuffer, ring: KillRing): void {
  const killed = ring.current();
  if (killed === undefined) throw userError("Kill ring is empty");
  const from = text.point;
  text.insertAtPoint(killed);
  text.setMark(from, false);
  text.lastAction = { kind: "yank", from, to: text.point };
}

export function yankPop(text: TextBuffer, ring: KillRing): void {
  const last = text.lastAction;
  if (last?.kind !== "yank") throw userError("The last command was not a paste");
  const killed = ring.rotate() ?? "";
  text.replaceAndMovePast(last.from, last.to, killed);
  text.setMark(last.from, false);
  text.lastAction = { kind: "yank", from: last.from, to: text.point };
}

export function requireRegion(text: TextBuffer) {
  const region = text.region;
  if (!region) throw userError("The mark is not set now, so there is no region");
  return region;
}

function killRange(
  text: TextBuffer,
  ring: KillRing,
  from: number,
  to: number,
  direction: KillDirection,
): void {
  if (from === to) {
    if (text.lastAction?.kind === "yank") text.lastAction = undefined;
    return;
  }
  const killed = text.slice(from, to);
  const previous = text.lastAction?.kind === "kill" ? (ring.current() ?? "") : undefined;
  if (previous === undefined) ring.push(killed);
  else ring.replaceHead(direction === "append" ? previous + killed : killed + previous);
  text.replace(from, to, "");
  text.lastAction = { kind: "kill" };
}

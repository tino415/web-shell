import type { Candidate } from "../../../shared/completion";
import { applyCandidate, type LineEdit } from "../../../shared/shell";
import { commonPrefix, inGroupOrder } from "./candidate-groups";
import type { Offer, ReplaceRange } from "./offer";

export type TabDirection = 1 | -1;

export type TabStart =
  { kind: "nothing" } | { kind: "edit"; edit: LineEdit } | { kind: "cycle"; cycle: TabCycle };

export function startTab(edit: LineEdit, offer: Offer): TabStart {
  const candidates = inGroupOrder(offer.candidates);
  const [only] = candidates;
  if (only === undefined) return { kind: "nothing" };
  if (candidates.length === 1) {
    return { kind: "edit", edit: applyCandidate(edit.line, offer.range, only) };
  }
  const prefix = commonPrefix(candidates.map((candidate) => candidate.insertText));
  const replaced = edit.line.slice(offer.range.replaceStart, offer.range.replaceEnd);
  if (prefix.length > replaced.length) {
    const extended = { insertText: prefix, appendSpace: false };
    return { kind: "edit", edit: applyCandidate(edit.line, offer.range, extended) };
  }
  return { kind: "cycle", cycle: new TabCycle(edit.line, offer.range, candidates) };
}

export class TabCycle {
  #index = -1;

  constructor(
    readonly baseLine: string,
    readonly range: ReplaceRange,
    readonly candidates: readonly Candidate[],
  ) {}

  get index(): number {
    return this.#index;
  }

  step(direction: TabDirection): LineEdit {
    const count = this.candidates.length;
    this.#index = this.#index === -1 && direction === -1 ? count - 1 : this.#index + direction;
    this.#index = (this.#index + count) % count;
    const candidate = this.candidates[this.#index]!;
    return applyCandidate(this.baseLine, this.range, {
      insertText: candidate.insertText,
      appendSpace: false,
    });
  }
}

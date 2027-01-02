import { describe, expect, it } from "vitest";
import type { Candidate } from "../kernel/contract";
import { lettersLaidOut, type Point } from "./key-layout";
import { candidatesSwiped } from "./name-words";

const layout = lettersLaidOut(360);

function trailOver(letters: string): Point[] {
  const centres = [...letters].map((letter) => layout.centres[letter]!);
  return centres.flatMap((to, index) => {
    const from = centres[index - 1] ?? to;
    return [0.25, 0.5, 0.75, 1].map((share) => ({
      x: from.x + (to.x - from.x) * share,
      y: from.y + (to.y - from.y) * share,
    }));
  });
}

function valuesSwiped(letters: string, candidates: readonly Candidate[]): string[] {
  return candidatesSwiped(trailOver(letters), candidates, layout).map(({ value }) => value);
}

const close: Candidate = { value: "Close buffer" };
const closeList: Candidate = { value: "Close list" };

describe("a swipe among the listed names", () => {
  it("may spell the name or the words its row shows", () => {
    const listed = [{ value: "save" }, { value: "zoom-in", label: "Larger text" }, close];
    expect(valuesSwiped("zoom", listed)[0]).toBe("zoom-in");
    expect(valuesSwiped("larger", listed)[0]).toBe("zoom-in");
  });

  it("gives a name once when both of its spellings fit", () => {
    expect(valuesSwiped("save", [{ value: "save", label: "Save" }])).toEqual(["save"]);
  });

  it("gives the first listed of two rows that start alike, then the other", () => {
    expect(valuesSwiped("close", [close, closeList])).toEqual(["Close buffer", "Close list"]);
    expect(valuesSwiped("close", [closeList, close])).toEqual(["Close list", "Close buffer"]);
  });

  it("reads the letters of a name with signs around them", () => {
    expect(valuesSwiped("scratch", [{ value: "*Messages*" }, { value: "*scratch*" }])).toEqual([
      "*scratch*",
    ]);
  });

  it("gives nothing where no listed name fits", () => {
    expect(valuesSwiped("zaq", [close, closeList])).toEqual([]);
  });
});

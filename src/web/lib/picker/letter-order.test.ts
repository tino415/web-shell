import { describe, expect, it } from "vitest";
import { closestRailMarks, inLetterOrder, railMarks } from "./letter-order";

const labelled = (labels: string[]) => labels.map((label) => ({ label }));
const many = (prefix: string, count: number) =>
  labelled(Array.from({ length: count }, (_, index) => prefix + String(index).padStart(3, "0")));
const labelsInOrder = (labels: string[]) =>
  inLetterOrder(labelled(labels)).map(({ label }) => label);

describe("the letter order", () => {
  it("puts chmod before cp", () => {
    expect(labelsInOrder(["cp", "chmod"])).toEqual(["chmod", "cp"]);
  });

  it("puts Xorg between xargs and xz", () => {
    expect(labelsInOrder(["xz", "Xorg", "xargs"])).toEqual(["xargs", "Xorg", "xz"]);
  });

  it("leaves the given list alone", () => {
    const given = labelled(["b", "a"]);
    inLetterOrder(given);
    expect(given).toEqual(labelled(["b", "a"]));
  });
});

describe("the marks beside the list", () => {
  it("split a letter with many entries by its second character", () => {
    const sorted = [...many("sa", 30), ...many("sy", 40)];
    expect(railMarks(sorted, (index) => index)).toEqual([
      { text: "S", index: 0 },
      { text: "sy", index: 30 },
    ]);
  });

  it("leave a letter with seven entries whole", () => {
    const sorted = [...many("sa", 3), ...many("sy", 4)];
    expect(railMarks(sorted, (index) => index * 30)).toEqual([{ text: "S", index: 0 }]);
  });

  it("are never closer than 12px", () => {
    const prefixes = ["aa", "ab", "ac", "b", "ca", "cb", "d", "e", "sa", "sb", "sc", "z"];
    const sorted = prefixes.flatMap((prefix, place) => many(prefix, 3 + ((place * 7) % 11)));
    const heights = railMarks(sorted, (index) => index).map(({ index }) => index);
    expect(heights.length).toBeGreaterThan(3);
    heights.slice(1).forEach((height, before) => {
      expect(height - heights[before]!).toBeGreaterThanOrEqual(closestRailMarks);
    });
  });

  it("keep a character of two code units whole", () => {
    expect(railMarks(labelled(["🦀 notes"]), () => 0)).toEqual([{ text: "🦀", index: 0 }]);
  });
});

import { describe, expect, test } from "vitest";
import { keyAt, keyHeight, keyRows, keysLaidOut, lettersLaidOut, type Key } from "./key-layout";

const keysFor = (width: number) => keysLaidOut(lettersLaidOut(width));
const centreOf = (key: Key) => ({ x: key.left + key.width / 2, y: key.top + keyHeight / 2 });
const overlap = (a: Key, b: Key) =>
  a.top === b.top && a.left + 0.001 < b.left + b.width && b.left + 0.001 < a.left + a.width;

describe.each([320, 360, 412, 1280])("the keys on a width of %i", (width) => {
  const keys = keysFor(width);

  test("are 34", () => {
    expect(keys).toHaveLength(34);
    expect(new Set(keys.map((key) => key.text)).size).toBe(34);
  });

  test("do not overlap and stay within the width", () => {
    const pairs = keys.flatMap((key, index) => keys.slice(index + 1).map((other) => [key, other]));
    expect(pairs.filter(([key, other]) => overlap(key!, other!))).toEqual([]);
    expect(keys.filter((key) => key.left < 0 || key.left + key.width > width + 0.001)).toEqual([]);
  });

  test("are each found at their centre", () => {
    expect(keys.map((key) => keyAt(centreOf(key), keys))).toEqual(keys);
  });

  test("have the hide key at its centre", () => {
    const hide = keys.find((key) => key.kind === "hide")!;
    expect(keyAt(centreOf(hide), keys)).toBe(hide);
  });

  test("have the centre of each letter where the layout puts it", () => {
    const { centres } = lettersLaidOut(width);
    const letters = keys.filter((key) => key.kind === "letter");
    expect(letters).toHaveLength(26);
    for (const key of letters) {
      expect(centres[key.text]!.x).toBeCloseTo(centreOf(key).x);
      expect(centres[key.text]!.y).toBeCloseTo(centreOf(key).y);
    }
  });

  test("end with the fourth row", () => {
    expect(keyAt({ x: width / 2, y: keyRows * keyHeight + 1 }, keys)).toBeUndefined();
  });
});

test("a touch beside the indented second row is on its nearest letter", () => {
  const keys = keysFor(360);
  const middleOfTheRow = 1.5 * keyHeight;
  expect(keyAt({ x: 2, y: middleOfTheRow }, keys)?.text).toBe("a");
  expect(keyAt({ x: 358, y: middleOfTheRow }, keys)?.text).toBe("l");
  expect(keyAt({ x: -1, y: middleOfTheRow }, keys)).toBeUndefined();
  expect(keyAt({ x: 361, y: middleOfTheRow }, keys)).toBeUndefined();
});

test("the signs, erase, space and hide stand around the letters", () => {
  const others = keysFor(400).filter((key) => key.kind !== "letter");
  expect(others.map(({ text, left, top, width }) => [text, left, top / keyHeight, width])).toEqual([
    ["-", 0, 2, 60],
    ["⌫", 340, 2, 60],
    [".", 0, 3, 40],
    ["/", 40, 3, 40],
    ["_", 80, 3, 40],
    ["~", 120, 3, 40],
    ["space", 160, 3, 180],
    ["hide", 340, 3, 60],
  ]);
});

test("the letters stand where they stood before the hide key", () => {
  const letters = keysFor(400).filter((key) => key.kind === "letter");
  const rowOf = (row: number) => letters.filter((key) => key.top === row * keyHeight);
  expect(letters.every((key) => key.width === 40)).toBe(true);
  expect(
    [0, 1, 2].map((row) => [
      rowOf(row)
        .map((key) => key.text)
        .join(""),
      rowOf(row).map((key) => key.left),
    ]),
  ).toEqual([
    ["qwertyuiop", [0, 40, 80, 120, 160, 200, 240, 280, 320, 360]],
    ["asdfghjkl", [20, 60, 100, 140, 180, 220, 260, 300, 340]],
    ["zxcvbnm", [60, 100, 140, 180, 220, 260, 300]],
  ]);
});

import { describe, expect, it } from "vitest";
import type { LineEnd } from "./change-outcome";
import { hasArrived, isAllDone, whatIsLeft, whereEachIs, type Carrying } from "./what-happened";

const names = ["a.txt", "b.txt", "build", "old.log"];
const from = new Set(["b.txt", "build", "stranger"]);
const to = new Set(["a.txt", "build", "other"]);

function exits(exitCode: number | null): LineEnd {
  return { status: "exited", exitCode, signal: null, endedAt: 2 };
}

describe("where each entry is after a line", () => {
  it("went, stayed, is in both folders or in neither", () => {
    expect([...whereEachIs(names, { from, to })]).toEqual([
      ["a.txt", "went"],
      ["b.txt", "stayed"],
      ["build", "inBoth"],
      ["old.log", "inNeither"],
    ]);
  });

  it.each([
    ["move", "went", true],
    ["move", "stayed", false],
    ["move", "inBoth", false],
    ["move", "inNeither", false],
    ["copy", "went", true],
    ["copy", "stayed", false],
    ["copy", "inBoth", true],
    ["copy", "inNeither", false],
  ] as const)("of a %s, an entry that %s has arrived: %s", (carrying, where, arrived) => {
    expect(hasArrived(carrying, where)).toBe(arrived);
  });

  it("is gone or still here after a delete", () => {
    expect([...whatIsLeft(["a.txt", "build"], new Set(["build", "stranger"]))]).toEqual([
      ["a.txt", "gone"],
      ["build", "stillHere"],
    ]);
  });
});

describe("a change of several entries is done", () => {
  const allWent = whereEachIs(["a.txt", "b"], { from: new Set(), to: new Set(["a.txt", "b"]) });
  const allInBoth = whereEachIs(["a.txt"], { from: new Set(["a.txt"]), to: new Set(["a.txt"]) });
  const oneStayed = whereEachIs(["a.txt", "b"], { from: new Set(["b"]), to: new Set(["a.txt"]) });

  it.each([
    ["exit code 0", exits(0)],
    ["exit code 1", exits(1)],
    ["a signal", exits(null)],
    ["an end not seen", "lost"],
    ["a line not taken", "notTaken"],
  ] as const)("when every entry of a move went, after %s too", (_, end) => {
    expect(isAllDone("move", allWent, end)).toBe(true);
  });

  it("when a copy ended well and every name is there", () => {
    expect(isAllDone("copy", allInBoth, exits(0))).toBe(true);
  });

  it.each([
    ["ended badly", exits(1)],
    ["was stopped by a signal", exits(null)],
    ["was not seen to end", "lost"],
    ["was not taken", "notTaken"],
  ] as const)("never for a copy that %s, though every name is there", (_, end) => {
    expect(isAllDone("copy", allInBoth, end)).toBe(false);
  });

  it.each<Carrying>(["move", "copy"])("never when an entry of a %s stayed", (carrying) => {
    expect(isAllDone(carrying, oneStayed, exits(0))).toBe(false);
  });

  it("never when an entry of a move is in both folders", () => {
    expect(isAllDone("move", allInBoth, exits(0))).toBe(false);
  });
});

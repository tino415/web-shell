import { describe, expect, it } from "vitest";
import { completionFrom, longestCommonPrefix } from "./completion";

describe("completionFrom", () => {
  const source = completionFrom([
    "fix-fill",
    "Save-buffer",
    { value: "fill-fix", label: "Fill" },
    "kill",
  ]);

  it("lists prefix matches before matches inside, each in the given order, ignoring case", () => {
    expect(source("FI")).toEqual([{ value: "fix-fill" }, { value: "fill-fix", label: "Fill" }]);
    expect(source("fill")).toEqual([{ value: "fill-fix", label: "Fill" }, { value: "fix-fill" }]);
  });

  it("compares by the spelling it is given", () => {
    const withoutDots = completionFrom(["a.b", "b.c"], (text) => text.replaceAll(".", ""));
    expect(withoutDots("ab")).toEqual([{ value: "a.b" }]);
    expect(withoutDots("B.")).toEqual([]);
    expect(withoutDots("b.")).toEqual([{ value: "b.c" }, { value: "a.b" }]);
  });

  it("offers every candidate for an empty input", () => {
    expect(source("")).toHaveLength(4);
  });

  it("offers nothing when nothing matches", () => {
    expect(source("zzz")).toEqual([]);
  });
});

describe("longestCommonPrefix", () => {
  it.each([
    [["switch-to-buffer", "switch-mode"], "switch-"],
    [["a"], "a"],
    [[], ""],
    [["abc", "xyz"], ""],
    [["~/📁 docs", "~/📝 notes"], "~/"],
    [["~/📁 docs", "~/📁 dots"], "~/📁 do"],
  ])("of %j is %j", (texts, expected) => {
    expect(longestCommonPrefix(texts)).toBe(expected);
  });
});

import { describe, expect, it } from "vitest";
import { completionFrom, longestCommonPrefix } from "./completion";

describe("completionFrom", () => {
  const source = completionFrom([
    "find-file",
    "Save-buffer",
    { value: "file-find", label: "Find" },
    "kill",
  ]);

  it("lists prefix matches before matches inside, each in the given order, ignoring case", () => {
    expect(source("FI")).toEqual([{ value: "find-file" }, { value: "file-find", label: "Find" }]);
    expect(source("file")).toEqual([{ value: "file-find", label: "Find" }, { value: "find-file" }]);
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

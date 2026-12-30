import { ChangeSet, Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { lineChanges } from "./line-changes";

function changesBetween(before: string, after: string) {
  const text = Text.of(before.split("\n"));
  const changes = ChangeSet.of(lineChanges(text, Text.of(after.split("\n"))), text.length);
  return { changes, result: changes.apply(text).toString() };
}

describe("lineChanges", () => {
  it.each([
    ["a line changed", "a\nb\nc", "a\nB\nc"],
    ["lines put in at the top", "a\nb", "x\ny\na\nb"],
    ["lines put in at the end", "a\nb", "a\nb\nc\nd"],
    ["lines taken out in the middle", "a\nb\nc\nd", "a\nd"],
    ["lines taken out at the end", "a\nb\nc", "a"],
    ["a line changed and others put in", "a\nb\nc", "A\nx\ny\nb\nc"],
    ["everything gone", "a\nb\n", ""],
    ["everything new", "", "a\nb\n"],
    ["the last line break gone", "a\nb\n", "a\nb"],
    ["equal lines that repeat", "a\na\na", "a\na"],
  ])("makes the new text: %s", (_, before, after) => {
    expect(changesBetween(before, after).result).toBe(after);
  });

  it("puts new lines in after the end of the line before them", () => {
    const { changes } = changesBetween("a\nb", "a\nx\nb");
    expect(changes.mapPos("a".length)).toBe("a".length);
    expect(changes.mapPos("a\n".length)).toBe("a\nx\n".length);
  });

  it("changes nothing between equal texts", () => {
    expect(changesBetween("a\nb", "a\nb").changes.empty).toBe(true);
  });

  it("leaves a place in an unchanged line where it was", () => {
    const { changes } = changesBetween("a\nb\nc\nd", "a longer\nb\nc\nD");
    expect(changes.mapPos("a\nb\n".length)).toBe("a longer\nb\n".length);
  });
});

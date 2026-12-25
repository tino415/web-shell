import { describe, expect, it } from "vitest";
import { longestLineOf } from "./longest-line";
import { plainOutput } from "./rendered-output";

describe("longestLineOf", () => {
  it("counts the characters of the longest line", () => {
    expect(longestLineOf(plainOutput("short\n\n1234567890\nmid", 80).lines)).toBe(10);
  });

  it("adds up the runs of one line", () => {
    const line = [
      { text: "123", style: "" },
      { text: "4567", style: "color: var(--ansi-1);" },
    ];
    expect(longestLineOf([line])).toBe(7);
  });

  it("is zero for an output with no line", () => {
    expect(longestLineOf([])).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import type { StepType } from "../diagram";
import { edgeColor } from "./edges";

describe("the colour of a step", () => {
  it.each<[StepType, string]>([
    ["call", "var(--color-diagram-call)"],
    ["set", "var(--color-diagram-set)"],
    ["branch", "var(--color-diagram-branch)"],
    ["loop", "var(--color-diagram-loop)"],
    ["block", "var(--color-muted)"],
    ["text", "var(--color-muted)"],
  ])("of a %s is %s", (type, color) => {
    expect(edgeColor(type)).toBe(color);
  });

  it("is the nested one for a call inside a field, where another kind keeps its own", () => {
    expect(edgeColor("call", true)).toBe("var(--color-diagram-nested)");
    expect(edgeColor("branch", true)).toBe("var(--color-diagram-branch)");
  });
});

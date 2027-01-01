import { describe, expect, it } from "vitest";
import { intern } from "../lisp";
import { DIAGRAM_STYLES, nextStyle, styleOf } from "./style";

describe("the diagram styles", () => {
  it("are flow, blocks and tree in that order", () => {
    expect(DIAGRAM_STYLES).toEqual(["flow", "blocks", "tree"]);
  });

  it("follow each other and wrap around", () => {
    expect(nextStyle("flow")).toBe("blocks");
    expect(nextStyle("blocks")).toBe("tree");
    expect(nextStyle("tree")).toBe("flow");
  });

  it.each(["flow", "blocks", "tree"] as const)("read the symbol %s as that style", (name) => {
    expect(styleOf(intern(name))).toBe(name);
  });

  it.each([
    ["the string", "tree"],
    ["another symbol", intern("cards")],
    ["nil", null],
    ["a number", 3],
  ])("read %s as flow", (_what, value) => {
    expect(styleOf(value)).toBe("flow");
  });
});

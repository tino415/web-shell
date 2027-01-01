import { describe, expect, it } from "vitest";
import { indentStyle } from "./indent";

describe("the indentation of a row", () => {
  it("grows with the depth and stops growing past eight levels", () => {
    expect([0, 3, 8, 9, 20].map(indentStyle)).toEqual([
      "--depth: 0",
      "--depth: 3",
      "--depth: 8",
      "--depth: 8",
      "--depth: 8",
    ]);
  });
});

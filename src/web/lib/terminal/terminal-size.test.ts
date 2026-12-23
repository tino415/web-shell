import { describe, expect, it } from "vitest";
import { terminalSizeFor } from "./terminal-size";

describe("terminalSizeFor", () => {
  it("fits whole cells across the list and leaves room for the block header", () => {
    expect(terminalSizeFor({ width: 336, height: 600, cellWidth: 7.8, cellHeight: 15.2 })).toEqual({
      cols: 43,
      rows: 33,
    });
  });

  it("never goes below a usable minimum", () => {
    expect(terminalSizeFor({ width: 50, height: 60, cellWidth: 8, cellHeight: 16 })).toEqual({
      cols: 20,
      rows: 5,
    });
  });

  it("falls back to 80 by 24 before the font is measured", () => {
    expect(terminalSizeFor({ width: 300, height: 300, cellWidth: 0, cellHeight: 0 })).toEqual({
      cols: 80,
      rows: 24,
    });
  });
});

import { describe, expect, it } from "vitest";
import { carryKeys } from "./carry-keys";

describe("carrying span keys through patches", () => {
  it("keeps a key that a patch after it leaves alone", () => {
    expect(carryKeys({ "10-20": true }, [{ from: 25, to: 30, insert: "" }])).toEqual({
      "10-20": true,
    });
    expect(carryKeys({ "10-20": true }, [{ from: 20, to: 20, insert: "x" }])).toEqual({
      "10-20": true,
    });
  });

  it("shifts a key by the change in length of a patch before it", () => {
    expect(carryKeys({ "10-20": true }, [{ from: 2, to: 4, insert: "abcde" }])).toEqual({
      "13-23": true,
    });
    expect(carryKeys({ "10-20": true }, [{ from: 10, to: 10, insert: "ab" }])).toEqual({
      "12-22": true,
    });
    expect(carryKeys({ "10-20": false }, [{ from: 0, to: 6, insert: "" }])).toEqual({
      "4-14": false,
    });
  });

  it("grows a key by a patch inside it", () => {
    expect(carryKeys({ "10-20": true }, [{ from: 12, to: 14, insert: "abcd" }])).toEqual({
      "10-22": true,
    });
    expect(carryKeys({ "10-20": true }, [{ from: 10, to: 20, insert: "(b)" }])).toEqual({
      "10-13": true,
    });
  });

  it("drops a key that a patch overlaps or covers", () => {
    expect(carryKeys({ "10-20": true }, [{ from: 5, to: 12, insert: "" }])).toEqual({});
    expect(carryKeys({ "10-20": true }, [{ from: 18, to: 25, insert: "x" }])).toEqual({});
    expect(carryKeys({ "10-20": true }, [{ from: 5, to: 25, insert: "x" }])).toEqual({});
  });

  it("applies several patches at once, each in the coordinates of the text before", () => {
    const patches = [
      { from: 30, to: 30, insert: "zz" },
      { from: 0, to: 0, insert: "a" },
      { from: 15, to: 16, insert: "bbb" },
    ];
    expect(carryKeys({ "10-20": true, "40-50": true, "5-8": true }, patches)).toEqual({
      "11-23": true,
      "45-55": true,
      "6-9": true,
    });
  });

  it("carries the index of a section behind its step's span", () => {
    expect(carryKeys({ "10-20:1": true }, [{ from: 0, to: 0, insert: "abc" }])).toEqual({
      "13-23:1": true,
    });
  });
});

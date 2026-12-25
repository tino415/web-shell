import { afterEach, describe, expect, it } from "vitest";
import {
  asRem,
  defaultTextSize,
  largerThan,
  recallTextSize,
  rememberTextSize,
  smallerThan,
} from "./text-size";

afterEach(() => localStorage.clear());

describe("the text size", () => {
  it("is 13 until one is chosen", () => {
    expect(defaultTextSize).toBe(13);
    expect(recallTextSize()).toBe(13);
  });

  it("is kept under its own key", () => {
    rememberTextSize(16);
    expect(localStorage.getItem("web-shell.text-size")).toBe("16");
    expect(recallTextSize()).toBe(16);
  });

  it.each(["15", "13.5", "big", ""])("is 13 when the kept value is %j", (kept) => {
    localStorage.setItem("web-shell.text-size", kept);
    expect(recallTextSize()).toBe(13);
  });

  it("steps to the neighbouring size", () => {
    expect(smallerThan(13)).toBe(12);
    expect(largerThan(13)).toBe(14);
    expect(largerThan(14)).toBe(16);
    expect(smallerThan(16)).toBe(14);
  });

  it("has no step past the ends", () => {
    expect(smallerThan(10)).toBeUndefined();
    expect(largerThan(20)).toBeUndefined();
  });

  it("is written in rem of a 16 pixel root", () => {
    expect(asRem(10)).toBe("0.625rem");
    expect(asRem(13)).toBe("0.8125rem");
    expect(asRem(20)).toBe("1.25rem");
  });
});

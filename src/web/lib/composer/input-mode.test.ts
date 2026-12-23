import { describe, expect, test } from "vitest";
import { defaultInputMode, otherMode } from "./input-mode";

const device = (matching: string[]) => (query: string) => ({ matches: matching.includes(query) });

describe("defaultInputMode", () => {
  test("a touch screen starts in tap mode", () => {
    expect(defaultInputMode(device(["(pointer: coarse)"]))).toBe("tap");
  });

  test("a touch screen with a stylus still starts in tap mode", () => {
    expect(defaultInputMode(device(["(pointer: coarse)", "(any-pointer: fine)"]))).toBe("tap");
  });

  test("a mouse and keyboard start in type mode", () => {
    expect(defaultInputMode(device(["(pointer: fine)", "(any-pointer: fine)"]))).toBe("type");
  });

  test("without media queries it starts in tap mode", () => {
    expect(defaultInputMode(undefined)).toBe("tap");
  });
});

test("the switch goes both ways", () => {
  expect(otherMode("tap")).toBe("type");
  expect(otherMode("type")).toBe("tap");
});

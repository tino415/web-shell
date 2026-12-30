import { describe, expect, it } from "vitest";
import { formatDuration } from "./duration";

describe("formatDuration", () => {
  it("shows tenths under ten seconds and whole units above", () => {
    expect(formatDuration(230)).toBe("0.2s");
    expect(formatDuration(9_940)).toBe("9.9s");
    expect(formatDuration(42_500)).toBe("42s");
    expect(formatDuration(185_000)).toBe("3m 05s");
    expect(formatDuration(7_380_000)).toBe("2h 03m");
  });
});

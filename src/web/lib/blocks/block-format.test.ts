import { describe, expect, it } from "vitest";
import { exitMark, formatDuration, homeShortened, shortenMiddle } from "./block-format";

describe("formatDuration", () => {
  it("shows tenths under ten seconds and whole units above", () => {
    expect(formatDuration(230)).toBe("0.2s");
    expect(formatDuration(9_940)).toBe("9.9s");
    expect(formatDuration(42_500)).toBe("42s");
    expect(formatDuration(185_000)).toBe("3m 05s");
    expect(formatDuration(7_380_000)).toBe("2h 03m");
  });
});

describe("exitMark", () => {
  const ended = { status: "exited" as const, endedAt: 0 };

  it("marks a clean exit plainly", () => {
    expect(exitMark({ ...ended, exitCode: 0, signal: null })).toEqual({ kind: "succeeded" });
  });

  it("shows the code of a failed command", () => {
    expect(exitMark({ ...ended, exitCode: 2, signal: null })).toEqual({
      kind: "failed",
      text: "2",
      spoken: "exit 2",
    });
  });

  it("shows the signal that ended a command", () => {
    expect(exitMark({ ...ended, exitCode: null, signal: "SIGINT" })).toEqual({
      kind: "failed",
      text: "SIGINT",
      spoken: "killed by SIGINT",
    });
  });
});

describe("homeShortened", () => {
  it("writes the home directory as a tilde", () => {
    expect(homeShortened("/home/me/src", "/home/me")).toBe("~/src");
    expect(homeShortened("/home/me", "/home/me")).toBe("~");
    expect(homeShortened("/home/meow", "/home/me")).toBe("/home/meow");
  });
});

describe("shortenMiddle", () => {
  it("leaves a short path alone", () => {
    expect(shortenMiddle("~/src", 20)).toBe("~/src");
  });

  it("keeps the first and the last parts of a long path", () => {
    expect(shortenMiddle("~/src/web-shell/src/web/lib/blocks", 24)).toBe("~/…/src/web/lib/blocks");
    expect(shortenMiddle("/usr/local/share/very/deep/folder", 22)).toBe("/usr/…/deep/folder");
  });

  it("cuts inside a single long name", () => {
    const shortened = shortenMiddle("/" + "a".repeat(40), 11);
    expect(shortened).toHaveLength(11);
    expect(shortened).toContain("…");
  });
});

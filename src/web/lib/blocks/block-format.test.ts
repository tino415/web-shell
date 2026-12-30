import { describe, expect, it } from "vitest";
import { exitMark } from "./block-format";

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

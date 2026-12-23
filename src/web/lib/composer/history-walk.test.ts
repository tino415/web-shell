import { describe, expect, test } from "vitest";
import type { HistoryEntry } from "../../../shared/protocol";
import { distinctLines, HistoryWalk } from "./history-walk";

const entry = (line: string): HistoryEntry => ({
  line,
  cwd: "/home",
  targetId: "local",
  ranAt: 0,
  exitCode: 0,
});

describe("HistoryWalk", () => {
  test("Up walks from the newest line to the oldest and stops there", () => {
    const walk = new HistoryWalk(["git status", "ls -la"], "");
    expect([walk.older(), walk.older(), walk.older()]).toEqual(["git status", "ls -la", null]);
  });

  test("Down walks back and ends on the draft that was there before", () => {
    const walk = new HistoryWalk(["git status", "ls -la"], "git ch");
    walk.older();
    walk.older();
    expect([walk.newer(), walk.newer(), walk.newer()]).toEqual(["git status", "git ch", null]);
  });

  test("Down before any Up does nothing", () => {
    expect(new HistoryWalk(["ls"], "x").newer()).toBeNull();
  });

  test("an empty history gives nothing", () => {
    expect(new HistoryWalk([], "").older()).toBeNull();
  });
});

describe("distinctLines", () => {
  test("keeps the first of each line and drops blank ones", () => {
    expect(distinctLines([entry("ls"), entry("pwd"), entry("ls"), entry("  ")])).toEqual([
      "ls",
      "pwd",
    ]);
  });
});

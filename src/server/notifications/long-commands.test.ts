import { beforeEach, describe, expect, test } from "vitest";
import type { BlockState, BlockSummary } from "../../shared/protocol";
import type { ShellNotification } from "../../shared/shell-notification";
import { FakeTarget } from "../session/fake-target";
import type { SessionEvent } from "../session/session-manager";
import { tellOfLongCommands } from "./long-commands";

const startedAt = 1_700_000_000_000;

let target: FakeTarget;
let shellsOnScreen: Set<string>;
let told: ShellNotification[];
let isStillWanted: () => boolean;
let emit: (event: SessionEvent) => void;

beforeEach(async () => {
  target = new FakeTarget("dev");
  shellsOnScreen = new Set();
  told = [];
  tellOfLongCommands({
    sessions: {
      onEvent(listener) {
        emit = listener;
        return () => {};
      },
      targetOfSession: () => target,
    },
    isOnScreen: (sessionId) => shellsOnScreen.has(sessionId),
    tell: async (notification, wanted) => {
      told.push(notification);
      isStillWanted = wanted;
    },
  });
});

function end(
  { seconds = 30, exitCode = 0, signal = null }: EndingOfACommand = {},
  block: Partial<BlockSummary> = {},
): ShellNotification | undefined {
  const state: BlockState = {
    status: "exited",
    exitCode,
    signal,
    endedAt: startedAt + seconds * 1000,
  };
  emit({
    audience: "attached",
    sessionId: "shell",
    message: {
      type: "blockExited",
      block: {
        id: "block",
        sessionId: "shell",
        line: "make release",
        cwd: "/srv/app",
        startedAt,
        size: { cols: 80, rows: 24 },
        state,
        ...block,
      },
    },
  });
  return told.at(-1);
}

interface EndingOfACommand {
  seconds?: number;
  exitCode?: number | null;
  signal?: string | null;
}

test("a command of 29.9 seconds is not told, one of 30 is", () => {
  expect(end({ seconds: 29.9 })).toBeUndefined();
  expect(end({ seconds: 30 })).toEqual({
    title: "make release",
    body: "Done in 30s\n/srv/app on dev",
    tag: "block",
    sessionId: "shell",
  });
});

test("a command whose shell is on a screen is not told", () => {
  shellsOnScreen.add("shell");
  expect(end()).toBeUndefined();

  shellsOnScreen.delete("shell");
  shellsOnScreen.add("another");
  expect(end()).toBeDefined();
});

test("a command told is no longer wanted once its shell is on a screen", () => {
  end();
  expect(isStillWanted()).toBe(true);
  shellsOnScreen.add("shell");
  expect(isStillWanted()).toBe(false);
});

test.each([
  [{ seconds: 252, exitCode: 0 }, "Done in 4m 12s"],
  [{ seconds: 252, exitCode: 1 }, "Exit 1 after 4m 12s"],
  [{ seconds: 48, exitCode: null, signal: "SIGKILL" }, "Killed by SIGKILL after 48s"],
  [{ seconds: 48, exitCode: null }, "Ended after 48s"],
])("%o reads %s", (ending, line) => {
  expect(end(ending)!.body.split("\n")[0]).toBe(line);
});

describe("the title", () => {
  test("is the command on one line", () => {
    expect(end({}, { line: "for a in 1 2\ndo echo $a\r\ndone" })!.title).toBe(
      "for a in 1 2 do echo $a done",
    );
  });

  test("is cut to 200 characters without breaking one", () => {
    expect(end({}, { line: "x".repeat(200) })!.title).toBe("x".repeat(200));
    expect(end({}, { line: "🚀".repeat(201) })!.title).toBe("🚀".repeat(199) + "…");
  });
});

describe("the folder", () => {
  test("starts at the home of the machine", async () => {
    const facts = await target.connect();
    target.summary = () => ({
      id: "dev",
      kind: "local",
      label: "dev",
      status: "connected",
      facts,
    });
    expect(end({}, { cwd: `${facts.home}/src/app` })!.body).toBe("Done in 30s\n~/src/app on dev");
  });

  test("takes 60 characters at most", () => {
    const folderOf = (cwd: string) =>
      end({}, { cwd })!
        .body.split("\n")[1]!
        .replace(/ on dev$/, "");

    expect(folderOf("/srv/" + "deep/".repeat(20) + "app")).toMatch(/^\/srv\/…\/.*deep\/app$/);
    expect(folderOf("/srv/a/" + "x".repeat(100)).length).toBeLessThanOrEqual(60);
  });
});

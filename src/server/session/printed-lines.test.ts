import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { linesTimeLimitMs } from "../../shared/lines";
import type { AgentTarget } from "../target/agentTarget";
import { createLocalTarget } from "../target/local";
import {
  agentProcessesMentioning,
  freshSession,
  runBlock,
  TemporaryDirectories,
  waitUntil,
} from "../target/testing";
import { printedLines } from "./printed-lines";

const directories = new TemporaryDirectories();
let target: AgentTarget;
let session: string;
let folder: string;

beforeAll(async () => {
  target = createLocalTarget({ id: "lines-test", env: process.env });
  await target.connect();
});

afterAll(async () => {
  await target.disconnect();
  directories.removeAll();
});

beforeEach(async () => {
  folder = directories.make();
  session = await freshSession(target);
  await runBlock(target, session, `cd ${folder}`);
});

const linesOf = (line: string, timeLimitMs?: number) =>
  printedLines(target, session, line, timeLimitMs);

describe("the lines a line prints", () => {
  it("come back without the empty ones", async () => {
    expect(await linesOf(String.raw`printf '%s\n' main 'with space' ''`)).toEqual({
      read: true,
      lines: ["main", "with space"],
    });
  });

  it("lose the carriage return that ends them", async () => {
    expect(await linesOf(String.raw`printf 'a\r\nb'`)).toEqual({ read: true, lines: ["a", "b"] });
  });

  it("are none when nothing is printed", async () => {
    expect(await linesOf("true")).toEqual({ read: true, lines: [] });
  });

  it("come from the folder of the session, which the line cannot leave", async () => {
    const inTheFolder = { read: true, lines: [folder] };
    expect(await linesOf("pwd")).toEqual(inTheFolder);
    expect(await linesOf("cd /tmp")).toEqual({ read: true, lines: [] });
    expect(await linesOf("pwd")).toEqual(inTheFolder);
  });

  it("know what a block exported", async () => {
    await runBlock(target, session, "export NAME='from a block'");
    expect(await linesOf('echo "$NAME"')).toEqual({ read: true, lines: ["from a block"] });
  });

  it("hold nothing of the error output", async () => {
    expect(await linesOf("echo warn >&2; echo fine")).toEqual({ read: true, lines: ["fine"] });
  });
});

describe("a line that fails", () => {
  it("says its status and the last line of its error output", async () => {
    expect(await linesOf("echo one; echo boom >&2; exit 3")).toEqual({
      read: false,
      reason: "failed",
      exitCode: 3,
      said: "boom",
    });
    expect(await linesOf(String.raw`printf 'first\nlast\n\n' >&2; exit 3`)).toMatchObject({
      said: "last",
    });
  });

  it("says nothing when it printed no error", async () => {
    expect(await linesOf("false")).toEqual({
      read: false,
      reason: "failed",
      exitCode: 1,
      said: "",
    });
  });

  it("is no timeout when its own status is the one of a timeout", async () => {
    expect(await linesOf("exit 124")).toMatchObject({ reason: "failed", exitCode: 124 });
    expect(await linesOf("exit 137")).toMatchObject({ reason: "failed", exitCode: 137 });
  });

  it("keeps its status when what it left running holds the output to the time limit", async () => {
    expect(await linesOf("sleep 47.125 2>/dev/null & exit 3", 2000)).toMatchObject({
      reason: "failed",
      exitCode: 3,
    });
  });
});

describe("a line that fails while a program it left prints on", () => {
  it("says its own error alone", async () => {
    const line = "(sleep 0.3; echo late) 2>/dev/null & echo real >&2; exit 3";
    expect(await linesOf(line)).toMatchObject({ exitCode: 3, said: "real" });
  });
});

describe("a line that starts with a dash", () => {
  it("is run and not read as options", async () => {
    expect(await linesOf("-x foo")).toMatchObject({ reason: "failed", exitCode: 127 });
  });
});

describe("the limits", () => {
  it("let 1000 lines through and no more", async () => {
    const reading = await linesOf("seq 1000");
    expect(reading).toMatchObject({ read: true });
    expect(reading.read && reading.lines.length).toBe(1000);
    expect(await linesOf("seq 1001")).toEqual({ read: false, reason: "tooManyLines" });
  });

  it("stop at 1 MB", async () => {
    expect(await linesOf(String.raw`head -c 1000001 /dev/zero | tr '\0' a`)).toEqual({
      read: false,
      reason: "tooManyBytes",
    });
    expect(await linesOf("yes")).toEqual({ read: false, reason: "tooManyBytes" });
  });

  it("end a slow line with what it started", async () => {
    expect(await linesOf("sleep 47.25", 300)).toEqual({ read: false, reason: "timedOut" });
    await oneSecond();
    expect(agentProcessesMentioning("sleep 47.25")).toEqual([]);
  });

  it("end what ignores the first signal, in front and in the background", async () => {
    const stubborn = "trap '' TERM; sleep 47.375";
    expect(await linesOf(stubborn, 300)).toEqual({ read: false, reason: "timedOut" });
    expect(await linesOf(`(${stubborn}) 2>/dev/null & echo started`, 300)).toEqual({
      read: false,
      reason: "timedOut",
    });
    await oneSecond();
    expect(agentProcessesMentioning("sleep 47.375")).toEqual([]);
  });

  it("end a program left in the background with its output open", async () => {
    const reading = await linesOf("sleep 47.5 2>/dev/null & echo started", 300);
    expect(reading).toEqual({ read: false, reason: "timedOut" });
    await oneSecond();
    expect(agentProcessesMentioning("sleep 47.5")).toEqual([]);
  });

  it("leave a program in the background with its output closed running", async () => {
    const before = Date.now();
    const reading = await linesOf("sleep 47.75 >/dev/null 2>&1 & echo started");
    expect(reading).toEqual({ read: true, lines: ["started"] });
    expect(Date.now() - before).toBeLessThan(linesTimeLimitMs);
    const [running] = agentProcessesMentioning("sleep 47.75");
    expect(running).toBeDefined();
    process.kill(Number.parseInt(running!, 10));
    await waitUntil(() => agentProcessesMentioning("sleep 47.75").length === 0);
  });
});

function oneSecond(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 1000));
}

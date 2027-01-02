import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { lineRunByteLimit } from "../../shared/line-run";
import type { AgentTarget } from "../target/agentTarget";
import { createLocalTarget } from "../target/local";
import type { CapturedRun } from "../target/target";
import {
  agentProcessesMentioning,
  freshSession,
  runBlock,
  TemporaryDirectories,
  waitUntil,
} from "../target/testing";
import { lineRunIn } from "./line-run";

const directories = new TemporaryDirectories();
let target: AgentTarget;
let folder: string;

beforeAll(async () => {
  target = createLocalTarget({ id: "line-run-test", env: process.env });
  await target.connect();
});

afterAll(async () => {
  await target.disconnect();
  directories.removeAll();
});

beforeEach(() => {
  folder = directories.make();
});

const runOf = (line: string, timeLimitMs?: number) => lineRunIn(target, folder, line, timeLimitMs);

const ended = (output: string, exitCode = 0) => ({
  ran: true,
  output,
  end: { how: "ended", exitCode },
});

describe("a line that ends", () => {
  it("shows what it printed, its errors among it, with the status 0", async () => {
    expect(await runOf("echo one; echo two >&2; echo three")).toEqual(ended("one\ntwo\nthree\n"));
  });

  it("keeps the end of its output as it was printed", async () => {
    expect(await runOf("printf 'a\\n\\n'")).toEqual(ended("a\n\n"));
    expect(await runOf("printf a")).toEqual(ended("a"));
    expect(await runOf("true")).toEqual(ended(""));
  });

  it("runs in the folder it is given", async () => {
    expect(await runOf("pwd")).toEqual(ended(`${folder}\n`));
  });

  it("is run and not read as options when it starts with a dash", async () => {
    expect(await runOf("-x foo")).toMatchObject({ end: { how: "ended", exitCode: 127 } });
  });

  it("says bash's own error with the status 1 for a folder that is missing", async () => {
    const run = await lineRunIn(target, join(folder, "gone"), "echo never");
    expect(run.end).toEqual({ how: "ended", exitCode: 1 });
    expect(run.output).toContain(`cd: ${folder}/gone: No such file or directory`);
    expect(run.output).not.toContain("never");
  });

  it.each([3, 124, 137])("keeps its own status %i", async (status) => {
    expect(await runOf(`echo said; exit ${status}`)).toEqual(ended("said\n", status));
  });
});

describe("the limits of a run", () => {
  it("stop a slow line and keep what it printed before", async () => {
    expect(await runOf("echo before; sleep 47.0625; echo after", 500)).toEqual({
      ran: true,
      output: "before\n",
      end: { how: "stoppedAtTheTimeLimit" },
    });
    await waitUntil(() => agentProcessesMentioning("sleep 47.0625").length === 0);
  });

  it("cut what is printed past 200 kB and let the line run to its end", async () => {
    const run = await runOf("head -c 300000 /dev/zero | tr '\\0' a; touch at-the-end");
    expect(run.end).toEqual({ how: "cut" });
    expect(run.output).toBe("a".repeat(lineRunByteLimit));
    expect(existsSync(join(folder, "at-the-end"))).toBe(true);
  });

  it("let exactly 200 kB through and cut what leaves no room for the status", async () => {
    const printing = (bytes: number) => runOf(`head -c ${bytes} /dev/zero | tr '\\0' a`);
    expect(await printing(lineRunByteLimit)).toEqual(ended("a".repeat(lineRunByteLimit)));
    expect(await printing(lineRunByteLimit + 64)).toMatchObject({
      output: "a".repeat(lineRunByteLimit),
      end: { how: "cut" },
    });
  });

  it("count the bytes that were printed and not those of their replacements", async () => {
    const run = await runOf("head -c 100000 /dev/zero | tr '\\0' '\\377'; exit 3");
    expect(run).toEqual(ended("\ufffd".repeat(100_000), 3));
  });

  it("end on a whole character", async () => {
    const run = await runOf("printf '€%.0s' {1..70000}");
    expect(run.end).toEqual({ how: "cut" });
    expect(run.output).toBe("€".repeat(Math.floor(lineRunByteLimit / 3)));
  });
});

describe("the environment of a run", () => {
  it("is the one of the login and not of a session that is open", async () => {
    const session = await freshSession(target);
    await runBlock(target, session, "export FROM_A_BLOCK=exported");
    const run = await runOf('echo "$HOME"; echo "${FROM_A_BLOCK-not set}"');
    expect(run).toEqual(ended(`${homedir()}\nnot set\n`));
    await target.closeSession(session);
  });

  it("leaves no session folder behind, also after a capture that throws", async () => {
    const sessionFolders = () => readdirSync(target.agent.hello!.sessionsDirectory).toSorted();
    const before = sessionFolders();
    await runOf("echo one");
    expect(sessionFolders()).toEqual(before);

    let during: string[] = [];
    const failing = lineRunIn(
      {
        openSession: (id) => target.openSession(id),
        closeSession: (id) => target.closeSession(id),
        capture: async () => {
          during = sessionFolders();
          throw new Error("the agent exited");
        },
      },
      folder,
      "echo one",
    );
    await expect(failing).rejects.toThrow("the agent exited");
    expect(during).toHaveLength(before.length + 1);
    expect(sessionFolders()).toEqual(before);
  });
});

describe("a session that cannot be closed", () => {
  const closing = (capture: () => Promise<CapturedRun>) =>
    lineRunIn(
      {
        openSession: async () => ({ cwd: "/" }),
        closeSession: async () => Promise.reject(new Error("the agent exited")),
        capture,
      },
      "/",
      "a line",
    );

  it("leaves the result and the error of the run as they are, and is logged", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    onTestFinished(() => logged.mockRestore());
    const captured = { exitCode: 0, stdout: "said\n", timedOut: false };
    expect(await closing(async () => captured)).toEqual(ended("said\n"));
    await expect(closing(async () => Promise.reject(new Error("no answer")))).rejects.toThrow(
      "no answer",
    );
    expect(logged).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledWith(
      "web-shell: could not close the session of a line:",
      "the agent exited",
    );
  });
});

describe("how a run is read", () => {
  const readAs = (captured: (mark: string) => CapturedRun) =>
    lineRunIn(
      {
        openSession: async () => ({ cwd: "/" }),
        closeSession: async () => undefined,
        capture: async ({ argv }) => captured(argv.at(-1)!),
      },
      "/",
      "a line",
    );

  it("a whole trailer wins over a time limit", async () => {
    const run = await readAs((mark) => ({
      exitCode: 124,
      stdout: `said\n\n${mark}\n3\n`,
      timedOut: true,
    }));
    expect(run).toEqual(ended("said\n", 3));
  });

  it("no trailer and no time limit leave the status of the capture", async () => {
    const run = await readAs(() => ({ exitCode: 126, stdout: "said\n", timedOut: false }));
    expect(run).toEqual(ended("said\n", 126));
  });
});

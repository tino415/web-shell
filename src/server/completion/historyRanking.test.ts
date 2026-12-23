import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import type { HistoryEntry } from "../../shared/protocol";
import { HistoryFile } from "../session/history";
import { historyRanking } from "./historyRanking";

let path: string;

beforeEach(async () => {
  path = join(await mkdtemp(join(tmpdir(), "web-shell-ranking-")), "history.jsonl");
});

function ran(line: string, targetId = "local"): HistoryEntry {
  return { line, cwd: "/", targetId, ranAt: 0, exitCode: 0 };
}

async function historyOf(...entries: HistoryEntry[]): Promise<HistoryFile> {
  const history = new HistoryFile(path);
  for (const entry of entries) await history.append(entry);
  return history;
}

test("every command of a line counts, per target", async () => {
  const history = await historyOf(
    ran("git status"),
    ran("git log | less"),
    ran("FOO=1 'make' all && make install"),
    ran("ls", "other"),
  );
  const ranking = historyRanking(history);

  expect(await ranking.timesRun("local")).toEqual(
    new Map([
      ["make", 2],
      ["git", 2],
      ["less", 1],
    ]),
  );
  expect(await ranking.timesRun("other")).toEqual(new Map([["ls", 1]]));
  expect(await ranking.timesRun("unknown")).toEqual(new Map());
});

test("a line run many times counts every run", async () => {
  const history = await historyOf(ran("make"), ran("make"), ran("make"), ran("ls"));

  expect(await historyRanking(history).timesRun("local")).toEqual(
    new Map([
      ["make", 3],
      ["ls", 1],
    ]),
  );
});

test("a line last run on another target still counts where it ran before", async () => {
  const history = await historyOf(ran("ls"), ran("ls"), ran("ls", "other"));
  const ranking = historyRanking(history);

  expect(await ranking.timesRun("local")).toEqual(new Map([["ls", 2]]));
  expect(await ranking.timesRun("other")).toEqual(new Map([["ls", 1]]));
});

test("a recorded line counts at once", async () => {
  const history = await historyOf(ran("ls"));
  const ranking = historyRanking(history, { now: () => 0 });
  expect(await ranking.timesRun("local")).toEqual(new Map([["ls", 1]]));

  await history.append(ran("make"));

  expect(await ranking.timesRun("local")).toEqual(
    new Map([
      ["ls", 1],
      ["make", 1],
    ]),
  );
});

test("lines written by another process are read once the counts are older than their lifetime", async () => {
  let now = 0;
  const ranking = historyRanking(await historyOf(ran("ls")), { lifetimeMs: 1_000, now: () => now });
  expect(await ranking.timesRun("local")).toEqual(new Map([["ls", 1]]));

  await new HistoryFile(path).append(ran("ls -l"));
  now = 500;
  expect(await ranking.timesRun("local")).toEqual(new Map([["ls", 1]]));
  now = 1_001;
  expect(await ranking.timesRun("local")).toEqual(new Map([["ls", 2]]));
});

test("the words that followed the same words count, at any depth, per target", async () => {
  const history = await historyOf(
    ran("git status"),
    ran("git status -s"),
    ran("git log | less"),
    ran("git remote add origin https://example.com/x.git"),
    ran("FOO=1 git remote -v"),
    ran("git 'status'", "other"),
  );
  const ranking = historyRanking(history);

  expect(await ranking.timesFollowed("local", ["git"])).toEqual(
    new Map([
      ["status", 2],
      ["log", 1],
      ["remote", 2],
    ]),
  );
  expect(await ranking.timesFollowed("local", ["git", "remote"])).toEqual(
    new Map([
      ["add", 1],
      ["-v", 1],
    ]),
  );
  expect(await ranking.timesFollowed("local", ["git", "status"])).toEqual(new Map([["-s", 1]]));
  expect(await ranking.timesFollowed("local", ["less"])).toEqual(new Map());
  expect(await ranking.timesFollowed("other", ["git"])).toEqual(new Map([["status", 1]]));
});

test("a recorded line counts at once for the words that follow", async () => {
  const history = await historyOf(ran("tar -c"));
  const ranking = historyRanking(history, { now: () => 0 });
  expect(await ranking.timesFollowed("local", ["tar"])).toEqual(new Map([["-c", 1]]));

  await history.append(ran("tar -x"));

  expect(await ranking.timesFollowed("local", ["tar"])).toEqual(
    new Map([
      ["-c", 1],
      ["-x", 1],
    ]),
  );
});

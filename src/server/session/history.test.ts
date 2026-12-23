import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import type { HistoryEntry } from "../../shared/protocol";
import { HistoryFile } from "./history";

let path: string;

beforeEach(async () => {
  path = join(await mkdtemp(join(tmpdir(), "web-shell-history-")), "history.jsonl");
});

function entry(line: string, ranAt: number): HistoryEntry {
  return { line, cwd: "/", targetId: "local", ranAt, exitCode: 0 };
}

test("an empty history answers nothing", async () => {
  expect(await new HistoryFile(path).query("", 10)).toEqual([]);
});

test("the query returns the newest distinct matching lines first", async () => {
  const history = new HistoryFile(path);
  for (const [index, line] of ["git status", "ls", "git log", "git status", "make"].entries()) {
    await history.append(entry(line, index));
  }

  const found = await history.query("git", 10);

  expect(found).toEqual([entry("git status", 3), entry("git log", 2)]);
  expect(await history.query("", 2)).toEqual([entry("make", 4), entry("git status", 3)]);
});

test("the file is JSON lines readable only by the owner", async () => {
  const history = new HistoryFile(path);
  await history.append(entry("echo secret", 1));

  expect(await readFile(path, "utf8")).toBe(JSON.stringify(entry("echo secret", 1)) + "\n");
  expect((await stat(path)).mode & 0o777).toBe(0o600);
});

test("broken lines are skipped", async () => {
  await writeFile(path, `not json\n{"line":1}\n${JSON.stringify(entry("ok", 1))}\n`);

  expect(await new HistoryFile(path).query("", 10)).toEqual([entry("ok", 1)]);
});

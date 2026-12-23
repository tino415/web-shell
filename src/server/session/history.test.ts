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

test("a query naming a target answers only the lines run there", async () => {
  const history = new HistoryFile(path);
  await history.append(entry("ls", 1));
  await history.append({ ...entry("ls -l", 2), targetId: "other" });

  expect(await history.query("ls", 10, "local")).toEqual([entry("ls", 1)]);
  expect(await history.query("ls", 10)).toHaveLength(2);
});

test("once the file grows a fifth past the kept entries it keeps only the newest", async () => {
  const history = new HistoryFile(path, { keptEntries: 5 });
  for (let index = 0; index < 6; index++) await history.append(entry(`echo ${index}`, index));
  expect(await linesIn(path)).toHaveLength(6);

  await history.append(entry("echo 6", 6));

  expect(await linesIn(path)).toEqual(
    [2, 3, 4, 5, 6].map((index) => JSON.stringify(entry(`echo ${index}`, index))),
  );
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  expect(await history.newest(10)).toHaveLength(5);
});

test("a file written before the cap is trimmed on the first append", async () => {
  const old = Array.from({ length: 8 }, (_, index) => JSON.stringify(entry(`old ${index}`, index)));
  await writeFile(path, old.join("\n") + "\n");

  await new HistoryFile(path, { keptEntries: 5 }).append(entry("new", 9));

  expect(await linesIn(path)).toEqual([...old.slice(4), JSON.stringify(entry("new", 9))]);
});

async function linesIn(file: string): Promise<string[]> {
  return (await readFile(file, "utf8")).split("\n").filter((line) => line !== "");
}

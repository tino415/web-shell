import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { Refusal } from "./refusal";
import { SavedCommands, savedCommandLimit, savedCommandsPath } from "./saved-commands";

let path: string;
let time: number;
const now = () => time;

beforeEach(async () => {
  path = savedCommandsPath(await mkdtemp(join(tmpdir(), "web-shell-saved-")));
  time = 1000;
});

test("lives in saved-commands.json in the home", () => {
  expect(savedCommandsPath("/home/web-shell")).toBe("/home/web-shell/saved-commands.json");
});

test("starts empty when the file does not exist", async () => {
  expect((await SavedCommands.open(path, now)).list()).toEqual([]);
});

test("keeps each line with when it was saved, newest first", async () => {
  const saved = await SavedCommands.open(path, now);
  await saved.save("git status");
  time = 2000;
  await saved.save("make test");

  expect(saved.list()).toEqual([
    { line: "make test", savedAt: 2000 },
    { line: "git status", savedAt: 1000 },
  ]);
});

test("saving a line again moves it to the top instead of keeping it twice", async () => {
  const saved = await SavedCommands.open(path, now);
  await saved.save("git status");
  await saved.save("make test");
  time = 3000;
  await saved.save("git status");

  expect(saved.list().map((command) => command.line)).toEqual(["git status", "make test"]);
  expect(saved.list()[0]!.savedAt).toBe(3000);
});

test("forgets a line", async () => {
  const saved = await SavedCommands.open(path, now);
  await saved.save("git status");
  await saved.save("make test");
  await saved.forget("git status");

  expect(saved.list().map((command) => command.line)).toEqual(["make test"]);
});

test("refuses an empty line", async () => {
  const saved = await SavedCommands.open(path, now);

  await expect(saved.save("   ")).rejects.toThrow(Refusal);
  expect(saved.list()).toEqual([]);
});

test(`refuses a new line once ${savedCommandLimit} are saved, and still moves a saved one up`, async () => {
  const saved = await SavedCommands.open(path, now);
  for (let index = 0; index < savedCommandLimit; index++) await saved.save(`echo ${index}`);

  await expect(saved.save("one too many")).rejects.toThrow(
    `${savedCommandLimit} commands are saved already. Remove one first.`,
  );
  await saved.save("echo 0");
  expect(saved.list()).toHaveLength(savedCommandLimit);
  expect(saved.list()[0]!.line).toBe("echo 0");
});

test("is written to a file only the owner can read, and read back on the next start", async () => {
  const saved = await SavedCommands.open(path, now);
  await saved.save("echo kept");

  expect((await stat(path)).mode & 0o777).toBe(0o600);
  expect(JSON.parse(await readFile(path, "utf8"))).toEqual([{ line: "echo kept", savedAt: 1000 }]);
  expect((await SavedCommands.open(path, now)).list()).toEqual([
    { line: "echo kept", savedAt: 1000 },
  ]);
});

test("skips entries it cannot read", async () => {
  await writeFile(path, JSON.stringify([{ line: "ls", savedAt: 5 }, { line: 3 }, "junk"]));

  expect((await SavedCommands.open(path, now)).list()).toEqual([{ line: "ls", savedAt: 5 }]);
});

test("tells its listeners the new list after each change", async () => {
  const saved = await SavedCommands.open(path, now);
  const heard: string[][] = [];
  saved.onChange((commands) => heard.push(commands.map((command) => command.line)));

  await saved.save("ls");
  await saved.save("pwd");
  await saved.forget("ls");

  expect(heard).toEqual([["ls"], ["pwd", "ls"], ["pwd"]]);
});

test("keeps the list it had when the file cannot be written", async () => {
  const saved = await SavedCommands.open(path, now);
  await saved.save("ls");
  const heard: string[][] = [];
  saved.onChange((commands) => heard.push(commands.map((command) => command.line)));
  await rm(path);
  await mkdir(path);
  await writeFile(join(path, "in-the-way"), "");

  await expect(saved.save("pwd")).rejects.toThrow();
  await expect(saved.forget("ls")).rejects.toThrow();

  expect(saved.list().map((command) => command.line)).toEqual(["ls"]);
  expect(heard).toEqual([]);
});

test("keeps every line of saves made at the same time", async () => {
  const saved = await SavedCommands.open(path, now);

  await Promise.all([saved.save("ls"), saved.save("pwd"), saved.forget("ls")]);

  expect(saved.list().map((command) => command.line)).toEqual(["pwd"]);
  expect((await SavedCommands.open(path, now)).list().map((command) => command.line)).toEqual([
    "pwd",
  ]);
});

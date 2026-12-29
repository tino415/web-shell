import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { textReadLimit, textWriteLimit } from "../../shared/text-files";
import type { AgentTarget } from "./agentTarget";
import { createLocalTarget } from "./local";
import { TemporaryDirectories } from "./testing";

const directories = new TemporaryDirectories();
let target: AgentTarget;
let directory: string;

beforeAll(async () => {
  target = createLocalTarget({ env: process.env });
  await target.connect();
});

beforeEach(() => {
  directory = directories.make();
});

afterAll(async () => {
  await target.disconnect();
  directories.removeAll();
});

function fileWith(content: string | Buffer, name = "file"): string {
  const path = join(directory, name);
  writeFileSync(path, content);
  return path;
}

async function timeOf(path: string): Promise<number> {
  const reading = await target.readTextFile(path);
  if (!reading.done) throw new Error(`${path} was not read: ${reading.failure}`);
  return reading.modifiedMs;
}

const awkwardText = `it's "quoted" $(id) \`id\` %41 \\x41\n\ttab, café 🐚\r\n\n`;

describe("readTextFile", () => {
  it("gives the text and the time of the file", async () => {
    const path = fileWith("café\n");
    utimesSync(path, 1_700_000_000.25, 1_700_000_000.25);
    expect(await target.readTextFile(path)).toEqual({
      done: true,
      text: "café\n",
      modifiedMs: 1_700_000_000_250,
    });
  });

  it("reads a file from before the first second of the clock", async () => {
    const path = fileWith("old");
    utimesSync(path, 0, 0);
    expect(await timeOf(path)).toBe(0);
    expect(await target.writeTextFile(path, "new", 0)).toMatchObject({ done: true });
  });

  it("keeps the mark at the start of a file", async () => {
    expect(await target.readTextFile(fileWith("\ufefftext"))).toMatchObject({
      text: "\ufefftext",
    });
  });

  it("a file one byte over the limit is refused as too large", async () => {
    const whole = "x".repeat(textReadLimit);
    expect(await target.readTextFile(fileWith(whole))).toMatchObject({ done: true, text: whole });
    expect(await target.readTextFile(fileWith(`${whole}y`))).toEqual({
      done: false,
      failure: "tooLarge",
    });
  });

  it("a file with a non-UTF-8 byte is refused as not text", async () => {
    expect(await target.readTextFile(fileWith(Buffer.from([0x61, 0xe9, 0x62])))).toEqual({
      done: false,
      failure: "notText",
    });
  });

  it("refuses a file with a zero byte as not text", async () => {
    expect(await target.readTextFile(fileWith("PNG\0data"))).toEqual({
      done: false,
      failure: "notText",
    });
  });

  it("tells a folder, a pipe and a missing file apart", async () => {
    execFileSync("mkfifo", [join(directory, "pipe")]);
    symlinkSync("nowhere", join(directory, "broken"));
    const failureOf = async (name: string) => target.readTextFile(join(directory, name));
    expect(await failureOf("")).toEqual({ done: false, failure: "isADirectory" });
    expect(await failureOf("pipe")).toEqual({ done: false, failure: "notAFile" });
    expect(await failureOf("gone")).toEqual({ done: false, failure: "missing" });
    expect(await failureOf("gone/further")).toEqual({ done: false, failure: "missing" });
    expect(await failureOf("broken")).toEqual({ done: false, failure: "missing" });
  });
});

describe("writeTextFile", () => {
  it("agent write replaces in one step and keeps mode", async () => {
    const path = fileWith("#!/bin/sh\n");
    chmodSync(path, 0o751);
    const before = statSync(path).ino;
    const writing = await target.writeTextFile(path, "#!/bin/sh\nid\n", await timeOf(path));
    expect(writing).toEqual({ done: true, modifiedMs: await timeOf(path) });
    expect(readFileSync(path, "utf8")).toBe("#!/bin/sh\nid\n");
    expect(statSync(path).ino).not.toBe(before);
    expect(statSync(path).mode & 0o7777).toBe(0o751);
    expect(readdirSync(directory)).toEqual(["file"]);
  });

  it("saves again with the time of the save before", async () => {
    const path = fileWith("one");
    const first = await target.writeTextFile(path, "two", await timeOf(path));
    if (!first.done) throw new Error(first.failure);
    expect(await target.writeTextFile(path, "three", first.modifiedMs)).toMatchObject({
      done: true,
    });
    expect(readFileSync(path, "utf8")).toBe("three");
  });

  it("agent write with an older time answers `changed` and leaves the file as it was", async () => {
    const path = fileWith("theirs");
    const older = (await timeOf(path)) - 1;
    expect(await target.writeTextFile(path, "mine", older)).toEqual({
      done: false,
      failure: "changed",
    });
    expect(readFileSync(path, "utf8")).toBe("theirs");
    expect(readdirSync(directory)).toEqual(["file"]);
  });

  it("notices a change within the same second", async () => {
    const path = fileWith("theirs");
    utimesSync(path, 1_700_000_000.000001, 1_700_000_000.000001);
    const read = await timeOf(path);
    utimesSync(path, 1_700_000_000.000002, 1_700_000_000.000002);
    expect(await target.writeTextFile(path, "mine", read)).toEqual({
      done: false,
      failure: "changed",
    });
  });

  it("answers `changed` for a file that is gone, and writes it when asked to write anyway", async () => {
    const path = join(directory, "gone");
    expect(await target.writeTextFile(path, "text", 5)).toEqual({
      done: false,
      failure: "changed",
    });
    expect(await target.writeTextFile(path, "text")).toMatchObject({ done: true });
    expect(readFileSync(path, "utf8")).toBe("text");
  });

  it("makes a new file and refuses one that exists already", async () => {
    const path = join(directory, "new");
    expect(await target.writeTextFile(path, "text", "absent")).toMatchObject({ done: true });
    expect(statSync(path).mode & 0o777).toBe(0o666 & ~process.umask());
    expect(await target.writeTextFile(path, "other", "absent")).toEqual({
      done: false,
      failure: "exists",
    });
    expect(readFileSync(path, "utf8")).toBe("text");
  });

  it("write through a link changes the link's target", async () => {
    mkdirSync(join(directory, "elsewhere"));
    const path = fileWith("old", "elsewhere/target");
    const link = join(directory, "link");
    symlinkSync("elsewhere/target", link);
    await target.writeTextFile(link, "new", await timeOf(link));
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("new");
  });

  it("answers `changed` when the link is moved to another file during the write", async () => {
    const [first, second] = [fileWith("first", "first"), fileWith("second", "second")];
    const link = join(directory, "link");
    symlinkSync("first", link);
    const tools = directories.make();
    const moveTheLink = `#!/bin/sh\nln -sfn second '${link}'\nPATH=\${PATH#*:} exec cp "$@"\n`;
    writeFileSync(join(tools, "cp"), moveTheLink, { mode: 0o755 });
    const slow = createLocalTarget({
      env: { ...process.env, PATH: `${tools}:${process.env.PATH}` },
    });
    await slow.connect();
    try {
      expect(await slow.writeTextFile(link, "mine", await timeOf(link))).toEqual({
        done: false,
        failure: "changed",
      });
    } finally {
      await slow.disconnect();
    }
    expect(readFileSync(first, "utf8")).toBe("first");
    expect(readFileSync(second, "utf8")).toBe("second");
    expect(readdirSync(directory).sort()).toEqual(["first", "link", "second"]);
  });

  it("makes the file a broken link names", async () => {
    symlinkSync("later", join(directory, "link"));
    expect(await target.writeTextFile(join(directory, "link"), "x", "absent")).toMatchObject({
      done: true,
    });
    expect(readFileSync(join(directory, "later"), "utf8")).toBe("x");
  });

  it("path and text with quotes, spaces, `$(id)` and newlines reach the agent unchanged", async () => {
    const folder = join(directory, "a \"b\" 'c'\n");
    const path = join(folder, "$(id) `id`; %41\n");
    expect(await target.makeDirectory(folder)).toEqual({ done: true });
    expect(await target.writeTextFile(path, awkwardText, "absent")).toMatchObject({ done: true });
    expect(readFileSync(path, "utf8")).toBe(awkwardText);
    expect(await target.readTextFile(path)).toMatchObject({ done: true, text: awkwardText });
    expect(readdirSync(directory)).toEqual(["a \"b\" 'c'\n"]);
  });

  it("a text of 200 kB saves and reads back the same", async () => {
    const text = "é%$'\n".repeat(Math.floor(textReadLimit / 6));
    const whole = text + "x".repeat(textReadLimit - Buffer.byteLength(text));
    expect(Buffer.byteLength(whole)).toBe(textReadLimit);
    const path = fileWith("small");
    await target.writeTextFile(path, whole, await timeOf(path));
    expect(await target.readTextFile(path)).toMatchObject({ done: true, text: whole });
  });

  it("saves an empty text", async () => {
    const path = fileWith("full");
    await target.writeTextFile(path, "", await timeOf(path));
    expect(readFileSync(path, "utf8")).toBe("");
  });

  it("refuses a text over the limit and one no file of text can hold", async () => {
    const path = fileWith("kept");
    const refusals = await Promise.all(
      ["x".repeat(textWriteLimit + 1), "a\0b", "\ud800"].map((text) =>
        target.writeTextFile(path, text),
      ),
    );
    expect(refusals.map((refusal) => !refusal.done && refusal.failure)).toEqual([
      "tooLarge",
      "notText",
      "notText",
    ]);
    expect(readFileSync(path, "utf8")).toBe("kept");
  });

  it("writes over no folder and into no missing folder", async () => {
    expect(await target.writeTextFile(directory, "x")).toEqual({
      done: false,
      failure: "isADirectory",
    });
    expect(await target.writeTextFile(join(directory, "no/file"), "x", "absent")).toEqual({
      done: false,
      failure: "missing",
    });
    expect(existsSync(join(directory, "no"))).toBe(false);
  });
});

describe("makeDirectory and statFile", () => {
  it("makes the missing folders on the way", async () => {
    const path = join(directory, "a/b/c");
    expect(await target.makeDirectory(path)).toEqual({ done: true });
    expect(statSync(path).isDirectory()).toBe(true);
    expect(await target.makeDirectory(path)).toEqual({ done: true });
  });

  it("refuses a name a file has", async () => {
    expect(await target.makeDirectory(fileWith("x"))).toEqual({ done: false, failure: "exists" });
  });

  it("gives the kind, size and time of a path", async () => {
    const path = fileWith("12345");
    utimesSync(path, 1_700_000_000, 1_700_000_000);
    expect(await target.statFile(path)).toEqual({
      done: true,
      kind: "file",
      size: 5,
      modifiedMs: 1_700_000_000_000,
    });
    expect(await target.statFile(directory)).toMatchObject({ kind: "directory" });
    expect(await target.statFile("/dev/null")).toMatchObject({ kind: "other" });
    expect(await target.statFile(join(directory, "gone"))).toEqual({
      done: false,
      failure: "missing",
    });
  });
});

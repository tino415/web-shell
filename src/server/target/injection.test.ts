import {
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { deleteLine, newFolderLine, renameLine } from "../../web/lib/files/change-lines";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AgentTarget } from "./agentTarget";
import { createLocalTarget } from "./local";
import { TemporaryDirectories, runBlock } from "./testing";

const directories = new TemporaryDirectories();
const marker = directories.make("web-shell-pwned-");
const outputs = directories.make();
const touch = (tag: string) => `touch "$WSP"${tag}`;

const evil = [
  `$(${touch("1")})`,
  `\`${touch("2")}\``,
  `'; ${touch("3")}; '`,
  `"; ${touch("4")}; "`,
  `\n${touch("5")}\n`,
  `\\x24(${touch("6")})`,
  `%24(${touch("7")})`,
  `$'\\x27'`,
].join(" ");
const evilOnOneLine = evil.replaceAll("\n", " ");

let target: AgentTarget;
let workspace: string;
let session: string;

beforeAll(async () => {
  target = createLocalTarget({ env: { ...process.env, WSP: `${marker}/` } });
  await target.connect();
  workspace = directories.make();
  writeFileSync(join(workspace, evil), "a file\n");
  writeFileSync(join(workspace, evilOnOneLine), "");
  mkdirSync(join(workspace, `dir ${evil}`));
  writeFileSync(join(workspace, `dir ${evil}`, "inside"), "");
  session = evil;
  await target.openSession(session);
  await runBlock(target, session, `cd ${workspace}; export WSP=${marker}/`);
});

afterEach(() => {
  expect(readdirSync(marker)).toEqual([]);
  expect(readdirSync(workspace).sort()).toEqual([`dir ${evil}`, evil, evilOnOneLine].sort());
});

afterAll(async () => {
  await target.disconnect();
  expect(readdirSync(marker)).toEqual([]);
  directories.removeAll();
});

describe("nothing typed or named is run as code", () => {
  it("keeps quoted text of a command line literal and carries it through the session state", async () => {
    const define = [
      "IFS= read -r -d '' EVIL <<'WEB_SHELL_END'",
      evil,
      "WEB_SHELL_END",
      "export EVIL",
      'alias evil="$EVIL"',
      `eval "evil_function() { printf '%s' $(printf %q "$EVIL"); }"`,
      "true",
    ].join("\n");
    expect((await runBlock(target, session, define)).exit.exitCode).toBe(0);
    const show = `printf '%s' "$EVIL" > ${outputs}/variable; evil_function > ${outputs}/function; alias evil > ${outputs}/alias`;
    expect((await runBlock(target, session, show)).exit.exitCode).toBe(0);
    expect(readFileSync(`${outputs}/variable`, "utf8")).toBe(`${evil}\n`);
    expect(readFileSync(`${outputs}/function`, "utf8")).toBe(`${evil}\n`);
    expect(readFileSync(`${outputs}/alias`, "utf8")).toContain("touch");
  });

  it("treats a session id as a name", async () => {
    expect(await target.sessionCwd(session)).toBe(workspace);
    expect((await runBlock(target, session, "true")).exit.exitCode).toBe(0);
    const other = `other ${evil}`;
    await target.openSession(other);
    expect((await runBlock(target, other, `cd ${workspace}`)).exit.exitCode).toBe(0);
    await target.closeSession(other);
    await expect(target.sessionCwd(other)).rejects.toThrow("unknown session");
    expect(await target.sessionCwd(session)).toBe(workspace);
  });

  it("lists file names byte for byte", async () => {
    const entries = await target.listDirectory(session, "");
    expect(entries.map((entry) => entry.name).sort()).toEqual(
      [`dir ${evil}`, evil, evilOnOneLine].sort(),
    );
    expect(await target.listDirectory(session, `dir ${evil}`)).toEqual([
      { name: "inside", isDirectory: false },
    ]);
    expect(await target.listDirectory(session, join(workspace, `dir ${evil}`))).toHaveLength(1);
  });

  it("completes file names and lines that hold code", async () => {
    const files = await target.bashComplete(session, "ls ", 3);
    expect(files.words).toEqual(expect.arrayContaining([evilOnOneLine]));
    for (const line of [
      `ls ${evil}`,
      `echo $(${touch("8")}) `,
      `echo \`${touch("8")}\` x`,
      `git checkout "${evil}`,
      `ssh -o ${evil}`,
      `${evil} x`,
    ]) {
      await target.bashComplete(session, line, line.length);
    }
  });

  describe("the lines Files runs", () => {
    const names = [
      "two words",
      'it\'s "quoted"',
      "-rf",
      "--help",
      "line\nbreak",
      "*",
      "$(touch 1)",
      evil.replaceAll("/", ""),
    ];

    async function inAFolder(run: (folder: string) => Promise<void>): Promise<void> {
      const folder = directories.make();
      await run(folder);
      await runBlock(target, session, "export HOME=");
      const withNoHome = directories.make();
      await run(withNoHome);
    }

    async function exitCodeOf(line: string): Promise<number | null> {
      return (await runBlock(target, session, line)).exit.exitCode;
    }

    it("make one folder of any name", async () => {
      await inAFolder(async (folder) => {
        for (const name of names) {
          expect(await exitCodeOf(newFolderLine(join(folder, name)))).toBe(0);
        }
        expect(readdirSync(folder).sort()).toEqual([...names].sort());
      });
    });

    it("delete a file, a folder or a link of any name, and nothing else", async () => {
      const entry = { size: null, modifiedAt: null };
      await inAFolder(async (folder) => {
        const kept = join(folder, "kept");
        mkdirSync(kept);
        writeFileSync(join(kept, "file"), "kept");
        for (const name of names) {
          const path = join(folder, name);
          writeFileSync(path, "");
          const file = { ...entry, name, kind: "file", isLink: false } as const;
          expect(await exitCodeOf(deleteLine(path, file))).toBe(0);
          expect(readdirSync(folder)).toEqual(["kept"]);
          mkdirSync(path);
          writeFileSync(join(path, "inside"), "");
          const real = { ...entry, name, kind: "directory", isLink: false } as const;
          expect(await exitCodeOf(deleteLine(path, real))).toBe(0);
          expect(readdirSync(folder)).toEqual(["kept"]);
          symlinkSync(kept, path);
          expect(await exitCodeOf(deleteLine(path, { ...real, isLink: true }))).toBe(0);
          expect(readdirSync(folder)).toEqual(["kept"]);
          symlinkSync(kept, path);
          expect(await exitCodeOf(deleteLine(path, real))).toBe(0);
          expect(readdirSync(folder)).toEqual(["kept"]);
        }
        expect(readFileSync(join(kept, "file"), "utf8")).toBe("kept");
      });
    });

    it("rename one entry to any name and back, and overwrite nothing", async () => {
      await inAFolder(async (folder) => {
        const plain = join(folder, "plain");
        for (const name of names) {
          const named = join(folder, name);
          writeFileSync(plain, name);
          await exitCodeOf(renameLine(plain, named));
          expect(readdirSync(folder)).toEqual([name]);
          await exitCodeOf(renameLine(named, plain));
          expect(readFileSync(plain, "utf8")).toBe(name);
          writeFileSync(named, "kept");
          await exitCodeOf(renameLine(plain, named));
          expect(readFileSync(named, "utf8")).toBe("kept");
          expect(readFileSync(plain, "utf8")).toBe(name);
          unlinkSync(named);
        }
      });
    });
  });

  it("passes capture arguments and directories untouched", async () => {
    const run = await target.capture({
      argv: ["printf", "%s", evil],
      sessionId: session,
      cwd: `dir ${evil}`,
      timeoutMs: 5_000,
      maxBytes: 10_000,
    });
    expect(run).toEqual({ exitCode: 0, stdout: evil, timedOut: false });
    const listing = await target.capture({
      argv: ["ls"],
      cwd: join(workspace, `dir ${evil}`),
      timeoutMs: 5_000,
      maxBytes: 10_000,
    });
    expect(listing.stdout).toBe("inside\n");
  });
});

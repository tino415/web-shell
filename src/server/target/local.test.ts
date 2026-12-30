import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../../shared/files";
import type { AgentTarget } from "./agentTarget";
import { agentScriptPath } from "../agent/agentScript";
import { AgentClient } from "../agent/agentClient";
import { splitFields } from "../agent/wire";
import { createLocalTarget, startLocalAgent } from "./local";
import {
  TemporaryDirectories,
  agentProcessesMentioning,
  freshSession,
  runBlock,
  waitUntil,
} from "./testing";

const directories = new TemporaryDirectories();
let target: AgentTarget;
let fakeBin: string;

beforeAll(async () => {
  fakeBin = directories.make();
  for (const name of ["fish", "carapace"]) {
    writeFileSync(join(fakeBin, name), "#!/bin/sh\n");
    chmodSync(join(fakeBin, name), 0o755);
  }
  target = createLocalTarget({
    id: "local-test",
    env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH ?? ""}` },
  });
  await target.connect();
});

afterAll(async () => {
  await target.disconnect();
  directories.removeAll();
});

describe("connect", () => {
  it("reports the facts of the machine", async () => {
    const facts = target.summary().facts;
    expect(target.summary()).toMatchObject({
      id: "local-test",
      kind: "local",
      status: "connected",
    });
    expect(facts).toMatchObject({
      hostname: execFileSync("uname", ["-n"], { encoding: "utf8" }).trim(),
      user: execFileSync("id", ["-un"], { encoding: "utf8" }).trim(),
      home: homedir(),
      kernel: execFileSync("uname", ["-sr"], { encoding: "utf8" }).trim(),
      arch: execFileSync("uname", ["-m"], { encoding: "utf8" }).trim(),
      completionSources: { bashCompletion: true, carapace: true, fish: true },
    });
    expect(facts?.osName).toMatch(/^Ubuntu \d/);
    expect(facts?.bashVersion).toMatch(/^5\.2\./);
  });

  it("lists every command name once, sorted", async () => {
    const names = target.summary().facts?.commandNames ?? [];
    expect(names).toEqual([...new Set(names)].sort());
    expect(names).toEqual(expect.arrayContaining(["bash", "ls", "cd", "fish", "carapace"]));
  });
});

describe("sessions", () => {
  it("opens in the home directory, follows cd and is gone after close", async () => {
    const session = "plain session";
    expect(await target.openSession(session)).toEqual({ cwd: homedir() });
    const directory = directories.make();
    await runBlock(target, session, `cd ${directory}`);
    expect(await target.sessionCwd(session)).toBe(directory);
    await target.closeSession(session);
    await expect(target.sessionCwd(session)).rejects.toThrow("unknown session");
  });

  it("starts over when a session is opened again", async () => {
    const session = await freshSession(target);
    await runBlock(target, session, "cd /; export OLD_STATE=1");
    await target.openSession(session);
    expect(await target.sessionCwd(session)).toBe(homedir());
    expect((await runBlock(target, session, 'echo "${OLD_STATE-gone}"')).output).toBe("gone\r\n");
  });
});

describe("listDirectory", () => {
  let session: string;
  let directory: string;

  beforeAll(async () => {
    directory = directories.make();
    mkdirSync(join(directory, "sub"));
    mkdirSync(join(directory, ".hidden-dir"));
    writeFileSync(join(directory, ".hidden-file"), "");
    writeFileSync(join(directory, "sub", "inner"), "");
    writeFileSync(Buffer.from(join(directory, "bad-\xff-byte"), "latin1"), "");
    session = await freshSession(target);
    await runBlock(target, session, `cd ${directory}; export HOME=${directory}/sub`);
  });

  it("lists the session directory with hidden entries", async () => {
    expect(sortedByName(await target.listDirectory(session, ""))).toEqual([
      { name: ".hidden-dir", isDirectory: true },
      { name: ".hidden-file", isDirectory: false },
      { name: "bad-�-byte", isDirectory: false },
      { name: "sub", isDirectory: true },
    ]);
  });

  it("resolves relative paths against the session directory and ~ against its HOME", async () => {
    const inner = [{ name: "inner", isDirectory: false }];
    expect(await target.listDirectory(session, "sub")).toEqual(inner);
    expect(await target.listDirectory(session, "./sub/")).toEqual(inner);
    expect(await target.listDirectory(session, "~")).toEqual(inner);
    expect(await target.listDirectory(session, `${directory}/sub`)).toEqual(inner);
    expect(await target.listDirectory(session, "~/")).toEqual(inner);
  });

  it("answers an empty list for a missing directory", async () => {
    expect(await target.listDirectory(session, "no-such-directory")).toEqual([]);
  });

  it("stops at five thousand entries", async () => {
    const crowded = directories.make();
    execFileSync("bash", ["-c", 'cd "$1" && touch file-{1..5100}', "_", crowded]);
    expect(await target.listDirectory(session, crowded)).toHaveLength(5000);
  });
});

describe("browseDirectory", () => {
  async function entriesOf(path: string): Promise<Map<string, BrowsedEntry>> {
    const reading = await target.browseDirectory(path);
    if (!reading.opened) throw new Error(`${path} did not open: ${reading.reason}`);
    return new Map(reading.entries.map((entry) => [entry.name, entry]));
  }

  it("tells the kinds apart and gives sizes and change times", async () => {
    const directory = directories.make();
    mkdirSync(join(directory, "sub"));
    writeFileSync(join(directory, "five"), "12345");
    writeFileSync(join(directory, ".hidden"), "");
    symlinkSync("sub", join(directory, "to-sub"));
    symlinkSync("five", join(directory, "to-five"));
    symlinkSync("nowhere", join(directory, "broken"));
    execFileSync("mkfifo", [join(directory, "pipe")]);

    const entries = await entriesOf(directory);

    const { modifiedAt } = entries.get("five")!;
    expect(Math.abs(Date.now() - modifiedAt!)).toBeLessThan(60_000);
    const seen = { size: expect.any(Number), modifiedAt: expect.any(Number) };
    expect([...entries.values()].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: ".hidden", kind: "file", isLink: false, ...seen, size: 0 },
      { name: "broken", kind: "other", isLink: true, size: null, modifiedAt: null },
      { name: "five", kind: "file", isLink: false, ...seen, size: 5 },
      { name: "pipe", kind: "other", isLink: false, ...seen },
      { name: "sub", kind: "directory", isLink: false, ...seen },
      { name: "to-five", kind: "file", isLink: true, ...seen, size: 5 },
      { name: "to-sub", kind: "directory", isLink: true, ...seen },
    ]);
  });

  it("brings awkward names back whole", async () => {
    const directory = directories.make();
    const names = ["-", "-dash", "*", "@", "a b", "new\nline"];
    for (const name of names) writeFileSync(join(directory, name), "");
    writeFileSync(join(directory, "-"), "8 bytes.");

    const entries = await entriesOf(directory);

    expect([...entries.keys()].sort()).toEqual(names.sort());
    expect(entries.get("-")?.size).toBe(8);
    expect(entries.get("new\nline")?.size).toBe(0);
  });

  it("reads an empty folder", async () => {
    expect(await target.browseDirectory(directories.make())).toEqual({
      opened: true,
      entries: [],
      truncated: false,
    });
  });

  it("says why a path did not open", async () => {
    const directory = directories.make();
    writeFileSync(join(directory, "file"), "");
    const refused = (reason: string) => ({ opened: false, reason });
    expect(await target.browseDirectory(join(directory, "gone"))).toEqual(refused("missing"));
    expect(await target.browseDirectory(join(directory, "file"))).toEqual(refused("notADirectory"));
  });

  it.skipIf(process.getuid?.() === 0)("is denied a locked folder", async () => {
    const locked = directories.make();
    chmodSync(locked, 0o000);
    expect(await target.browseDirectory(locked)).toEqual({ opened: false, reason: "denied" });
  });

  it("stops at five thousand entries and says so", async () => {
    const crowded = directories.make();
    execFileSync("bash", ["-c", 'cd "$1" && touch file-{1..5001}', "_", crowded]);
    const reading = await target.browseDirectory(crowded);
    expect(reading).toMatchObject({ opened: true, truncated: true });
    expect(reading.opened && reading.entries).toHaveLength(5000);
    expect(reading.opened && reading.entries.every((entry) => entry.size === 0)).toBe(true);
  });
});

describe("measureFolder", () => {
  const empty = { measured: true, files: 0, folders: 0, bytes: 0, whole: true };

  function folderWithSevenBytes(): string {
    const folder = directories.make();
    mkdirSync(join(folder, "sub", "deep"), { recursive: true });
    writeFileSync(join(folder, "five"), "12345");
    writeFileSync(join(folder, "sub", ".hidden"), "1");
    writeFileSync(join(folder, "sub", "deep", "new\nline"), "1");
    return folder;
  }

  it("counts files and folders at any depth and adds up the size of the files", async () => {
    expect(await target.measureFolder(folderWithSevenBytes())).toEqual({
      measured: true,
      files: 3,
      folders: 2,
      bytes: 7,
      whole: true,
    });
  });

  it("counts what a link to a folder points to, and no further links", async () => {
    const link = join(directories.make(), "link");
    const folder = directories.make();
    symlinkSync(folder, link);
    symlinkSync(folderWithSevenBytes(), join(folder, "elsewhere"));
    expect(await target.measureFolder(link)).toMatchObject({ files: 1, folders: 0, whole: true });
  });

  it("finds nothing in an empty folder", async () => {
    expect(await target.measureFolder(directories.make())).toEqual(empty);
  });

  it("says why a path was not measured", async () => {
    const directory = directories.make();
    writeFileSync(join(directory, "file"), "");
    const refused = (reason: string) => ({ measured: false, reason });
    expect(await target.measureFolder(join(directory, "gone"))).toEqual(refused("missing"));
    expect(await target.measureFolder(join(directory, "file"))).toEqual(refused("notADirectory"));
  });

  it.skipIf(process.getuid?.() === 0)("counts the rest beside a closed folder", async () => {
    const folder = folderWithSevenBytes();
    const closed = join(folder, "sub", "deep");
    chmodSync(closed, 0o000);
    const measuring = await target.measureFolder(folder);
    const measuringOfClosed = await target.measureFolder(closed);
    chmodSync(closed, 0o700);
    expect(measuring).toEqual({ measured: true, files: 2, folders: 2, bytes: 6, whole: false });
    expect(measuringOfClosed).toEqual({ measured: false, reason: "denied" });
  });

  it("stops at a hundred thousand entries and says so", async () => {
    const crowded = directories.make();
    execFileSync("bash", ["-c", 'cd "$1" && seq 100001 | xargs touch', "_", crowded]);
    const measuring = await target.measureFolder(crowded);
    expect(measuring).toMatchObject({ measured: true, folders: 0, whole: false });
    expect(measuring.measured && measuring.files).toBeLessThanOrEqual(100_000);
  });

  it("is whole when it holds exactly as many entries as the limit", async () => {
    const folder = folderWithSevenBytes();
    const client = new AgentClient(() => startLocalAgent(process.env));
    const measure = async (limit: string) =>
      splitFields(await client.request("measure-folder", [folder, limit]));
    const [, ...atTheLimit] = await measure("5");
    const [, files, folders, , whole] = await measure("4");
    await client.stop();
    expect(atTheLimit).toEqual(["3", "2", "7", "1"]);
    expect([Number(files) + Number(folders), whole]).toEqual([4, "0"]);
  });

  it("counts nothing on a machine without find, and says it is not whole", async () => {
    const tools = directories.make();
    execFileSync("bash", ["-c", 'ln -s /usr/bin/* "$1" && rm -- "$1/find"', "_", tools]);
    const machine = createLocalTarget({ env: { ...process.env, PATH: tools } });
    const measuring = await machine.measureFolder(folderWithSevenBytes());
    await machine.disconnect();
    expect(measuring).toEqual({ ...empty, whole: false });
  });
});

describe("readFile", () => {
  function fileWith(content: string | Buffer, name = "file"): string {
    const path = join(directories.make(), name);
    writeFileSync(path, content);
    return path;
  }

  it("brings a short text back whole", async () => {
    expect(await target.readFile(fileWith("café\ntwo lines\n"))).toEqual({
      read: true,
      text: "café\ntwo lines\n",
      truncated: false,
    });
  });

  it("cuts a file one byte above the limit and none at the limit", async () => {
    const whole = "x".repeat(128_000);
    expect(await target.readFile(fileWith(whole))).toEqual({
      read: true,
      text: whole,
      truncated: false,
    });
    expect(await target.readFile(fileWith(`${whole}y`))).toEqual({
      read: true,
      text: whole,
      truncated: true,
    });
  });

  it("leaves out a character the limit cuts in half", async () => {
    const before = "x".repeat(127_999);
    expect(await target.readFile(fileWith(`${before}é and more`))).toEqual({
      read: true,
      text: before,
      truncated: true,
    });
  });

  it("reads UTF-16 with its mark in both byte orders", async () => {
    const littleEndian = Buffer.from("\ufeff<batch>é</batch>", "utf16le");
    const bigEndian = Buffer.from(littleEndian).swap16();
    const reading = { read: true, text: "<batch>é</batch>", truncated: false };
    expect(await target.readFile(fileWith(littleEndian))).toEqual(reading);
    expect(await target.readFile(fileWith(bigEndian))).toEqual(reading);
  });

  it("takes a file with a zero byte for no text", async () => {
    expect(await target.readFile(fileWith("PNG\0data"))).toEqual({
      read: false,
      reason: "notText",
    });
  });

  it("opens no pipe, folder or broken link", async () => {
    const directory = directories.make();
    execFileSync("mkfifo", [join(directory, "pipe")]);
    symlinkSync("nowhere", join(directory, "broken"));
    const refused = { read: false, reason: "notAFile" };
    expect(await target.readFile(join(directory, "pipe"))).toEqual(refused);
    expect(await target.readFile(directory)).toEqual(refused);
    expect(await target.readFile(join(directory, "broken"))).toEqual(refused);
  });

  it("says that a file is gone", async () => {
    expect(await target.readFile(join(directories.make(), "gone"))).toEqual({
      read: false,
      reason: "missing",
    });
  });

  it.skipIf(process.getuid?.() === 0)("is denied a locked file", async () => {
    const locked = fileWith("secret");
    chmodSync(locked, 0o000);
    expect(await target.readFile(locked)).toEqual({ read: false, reason: "denied" });
  });

  it.each(["-dash", "a b", "new\nline"])("reads a file named %j", async (name) => {
    expect(await target.readFile(fileWith("text", name))).toMatchObject({ text: "text" });
  });

  it("reads a file whose size the machine gives as zero", async () => {
    expect(await target.readFile("/proc/version")).toEqual({
      read: true,
      text: expect.stringMatching(/^Linux version /),
      truncated: false,
    });
  });
});

describe("capture", () => {
  it("returns stdout and the exit code, drops stderr and reads nothing", async () => {
    expect(
      await target.capture({
        argv: ["sh", "-c", "echo out; echo err >&2; cat; exit 3"],
        timeoutMs: 5_000,
        maxBytes: 1_000,
      }),
    ).toEqual({ exitCode: 3, stdout: "out\n", timedOut: false });
  });

  it("passes the argv to the program without a shell", async () => {
    const argv = ["printf", "%s|", "$HOME", "*", ";", "`id`", "a b", "'q'"];
    const { stdout } = await target.capture({ argv, timeoutMs: 5_000, maxBytes: 1_000 });
    expect(stdout).toBe("$HOME|*|;|`id`|a b|'q'|");
  });

  it("keeps at most maxBytes of stdout", async () => {
    const { stdout } = await target.capture({
      argv: ["head", "-c", "1000000", "/dev/zero"],
      timeoutMs: 5_000,
      maxBytes: 10,
    });
    expect(stdout).toBe("\0".repeat(10));
  });

  it("kills the program after timeoutMs", async () => {
    const started = Date.now();
    const run = await target.capture({ argv: ["sleep", "35.3"], timeoutMs: 300, maxBytes: 100 });
    expect(run.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(3_000);
    await waitUntil(() => agentProcessesMentioning("sleep 35.3").length === 0);
  });

  it("runs in the session directory with the session environment", async () => {
    const session = await freshSession(target);
    const directory = directories.make();
    await runBlock(target, session, `cd ${directory}; export CAPTURED='from session'`);
    const argv = ["sh", "-c", 'pwd; echo "$CAPTURED"'];
    expect(
      (await target.capture({ argv, sessionId: session, timeoutMs: 5_000, maxBytes: 1_000 }))
        .stdout,
    ).toBe(`${directory}\nfrom session\n`);
    expect(
      (
        await target.capture({
          argv,
          sessionId: session,
          cwd: "/",
          timeoutMs: 5_000,
          maxBytes: 1_000,
        })
      ).stdout,
    ).toBe("/\nfrom session\n");
  });

  it("runs in the given directory without a session", async () => {
    const directory = realpathSync(directories.make());
    const { stdout } = await target.capture({
      argv: ["pwd"],
      cwd: directory,
      timeoutMs: 5_000,
      maxBytes: 1_000,
    });
    expect(stdout).toBe(`${directory}\n`);
  });
});

describe("finding the bash-completion library", () => {
  function findInFiles(...files: string[]): string {
    const script = `source <(head -n -1 "$1"); shift; agent_find_completion_library_in_files "$@"`;
    try {
      return execFileSync(
        "bash",
        ["--noprofile", "--norc", "-c", script, "_", agentScriptPath(), ...files],
        {
          encoding: "utf8",
        },
      );
    } catch {
      return "";
    }
  }

  function makeFile(path: string, content: string): string {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, content);
    return path;
  }

  it("follows the profile script NixOS sources from /etc/bashrc to the library beside it", () => {
    const store = directories.make();
    const wrapper = `${store}/bash-completion-2.11/etc/profile.d/bash_completion.sh`;
    makeFile(wrapper, "# loads the library\n");
    const library = makeFile(
      `${store}/bash-completion-2.11/share/bash-completion/bash_completion`,
      "",
    );
    const bashrc = makeFile(
      `${store}/etc/bashrc`,
      `if shopt -q progcomp; then\n  . ${wrapper}\nfi\n`,
    );
    expect(findInFiles(`${store}/missing`, bashrc)).toBe(library);
  });

  it("reads the library path out of a wrapper that lives elsewhere", () => {
    const store = directories.make();
    const library = makeFile(`${store}/lib/bash_completion`, "");
    const wrapper = makeFile(`${store}/profile.d/bash_completion.sh`, `  . "${library}"\n`);
    const bashrc = makeFile(`${store}/bashrc`, `[ -r ${wrapper} ] && . ${wrapper}\n`);
    expect(findInFiles(bashrc)).toBe(library);
  });

  it("finds nothing when no file names a readable library", () => {
    const store = directories.make();
    const bashrc = makeFile(
      `${store}/bashrc`,
      ". /nonexistent/share/bash-completion/bash_completion\n",
    );
    expect(findInFiles(bashrc)).toBe("");
  });
});

function sortedByName<Entry extends { name: string }>(entries: Entry[]): Entry[] {
  return [...entries].sort((left, right) => (left.name < right.name ? -1 : 1));
}

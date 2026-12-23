import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AgentTarget } from "./agentTarget";
import { agentScriptPath } from "../agent/agentScript";
import { createLocalTarget } from "./local";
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

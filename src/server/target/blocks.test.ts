import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AgentTarget } from "./agentTarget";
import { createLocalTarget } from "./local";
import {
  TemporaryDirectories,
  agentProcessesMentioning,
  finished,
  freshSession,
  outputSoFar,
  runBlock,
  waitUntil,
} from "./testing";

const directories = new TemporaryDirectories();
let target: AgentTarget;

beforeAll(async () => {
  target = createLocalTarget({ env: { ...process.env, WEB_SHELL_SERVER_ONLY: "server secret" } });
  await target.connect();
});

afterAll(async () => {
  await target.disconnect();
  directories.removeAll();
});

function stateFile(sessionId: string, name: string): string {
  const key = createHash("sha256").update(sessionId).digest("hex");
  return join(target.agent.hello?.runtimeDirectory ?? "", "sessions", key, name);
}

describe("a block", () => {
  it("starts in the home directory with the login environment and a colour terminal", async () => {
    const session = await freshSession(target);
    const { output, exit } = await runBlock(
      target,
      session,
      'printf "%s|%s|%s|%s\\n" "$PWD" "$TERM" "$COLORTERM" "${WEB_SHELL_SERVER_ONLY-unset}"',
    );
    expect(exit).toEqual({ exitCode: 0, signal: null });
    expect(output).toBe(`${realpathSync(homedir())}|xterm-256color|truecolor|unset\r\n`);
  });

  it("carries the directory, exports, aliases and functions into the next block", async () => {
    const session = await freshSession(target);
    const directory = directories.make();
    const first = await runBlock(
      target,
      session,
      `cd ${directory} && export CARRIED='a b' && alias ll='echo aliased' && greet() { echo "hi $1"; }`,
    );
    expect(first.exit.exitCode).toBe(0);
    const second = await runBlock(target, session, 'pwd; echo "$CARRIED"; ll; greet you');
    expect(second.output).toBe(`${directory}\r\na b\r\naliased\r\nhi you\r\n`);
    expect(await target.sessionCwd(session)).toBe(directory);
  });

  it("forgets what a block unsets", async () => {
    const session = await freshSession(target);
    await runBlock(target, session, "export GONE=1; alias gone=true; gone_function() { :; }");
    await runBlock(target, session, "unset GONE; unalias gone; unset -f gone_function");
    const { output } = await runBlock(
      target,
      session,
      'echo "${GONE-unset}"; alias gone 2>/dev/null || echo no alias; declare -F gone_function || echo no function',
    );
    expect(output).toBe("unset\r\nno alias\r\nno function\r\n");
  });

  it("returns the status of the line and keeps state after exit and failures", async () => {
    const session = await freshSession(target);
    const directory = directories.make();
    expect((await runBlock(target, session, "false")).exit).toEqual({ exitCode: 1, signal: null });
    const exited = await runBlock(
      target,
      session,
      `cd ${directory}; export AFTER_EXIT=yes; exit 7`,
    );
    expect(exited.exit).toEqual({ exitCode: 7, signal: null });
    const failed = await runBlock(
      target,
      session,
      "set -e; export AFTER_FAILURE=yes; false; echo not here",
    );
    expect(failed.exit.exitCode).toBe(1);
    expect(failed.output).toBe("");
    const { output } = await runBlock(target, session, 'pwd; echo "$AFTER_EXIT $AFTER_FAILURE"');
    expect(output).toBe(`${directory}\r\nyes yes\r\n`);
  });

  it("saves state after Ctrl-C", async () => {
    const session = await freshSession(target);
    const directory = directories.make();
    const block = target.spawnBlock(
      session,
      `cd ${directory}; export INTERRUPTED=yes; echo ready; sleep 33.1; echo not reached`,
      { cols: 80, rows: 24 },
    );
    const output = outputSoFar(block);
    const done = finished(block);
    await waitUntil(() => output().includes("ready"));
    block.write("\x03");
    const { exit } = await done;
    expect(exit.exitCode ?? exit.signal).toBeOneOf([130, "SIGINT"]);
    expect(output()).not.toContain("not reached");
    expect(agentProcessesMentioning("sleep 33.1")).toEqual([]);
    expect((await runBlock(target, session, 'pwd; echo "$INTERRUPTED"')).output).toBe(
      `${directory}\r\nyes\r\n`,
    );
  });

  it("sends a signal to the whole foreground job", async () => {
    const session = await freshSession(target);
    const block = target.spawnBlock(session, "echo ready; sleep 34.1 | sleep 34.2", {
      cols: 80,
      rows: 24,
    });
    const output = outputSoFar(block);
    const done = finished(block);
    await waitUntil(() => output().includes("ready"));
    block.signal("TERM");
    await done;
    await waitUntil(() => agentProcessesMentioning("sleep 34.").length === 0);
  });

  it("takes terminal input and follows a resize", async () => {
    const session = await freshSession(target);
    const block = target.spawnBlock(
      session,
      'read -r answer; echo "got:$answer"; read -r; stty size',
      { cols: 80, rows: 24 },
    );
    const done = finished(block);
    block.write("hello\r");
    block.resize({ cols: 101, rows: 41 });
    block.write("\r");
    const { output, exit } = await done;
    expect(exit.exitCode).toBe(0);
    expect(output).toContain("got:hello\r\n");
    expect(output).toContain("41 101\r\n");
  });

  it("delivers all output before it reports the exit", async () => {
    const session = await freshSession(target);
    const { output } = await runBlock(
      target,
      session,
      "head -c 300000 /dev/zero | tr '\\0' x; echo; echo end",
    );
    expect(output.endsWith("end\r\n")).toBe(true);
    expect(output.replace(/[^x]/g, "").length).toBe(300000);
  });

  it("keeps readonly and special variables out of the saved state without errors", async () => {
    const session = await freshSession(target);
    const first = await runBlock(
      target,
      session,
      "export BASHOPTS SHELLOPTS PPID UID EUID SHLVL OLDPWD BASH_VERSINFO 2>/dev/null; readonly KEPT_READONLY=1; declare -rx EXPORTED_READONLY=2; true",
    );
    expect(first.exit.exitCode).toBe(0);
    const second = await runBlock(target, session, "echo clean");
    expect(second.output).toBe("clean\r\n");
    const exports = readFileSync(stateFile(session, "exports.bash"), "utf8");
    for (const name of [
      "BASHOPTS",
      "SHELLOPTS",
      "PPID",
      "UID",
      "EUID",
      "SHLVL",
      "OLDPWD",
      "PWD",
      "EXPORTED_READONLY",
      "BASH_VERSINFO",
    ]) {
      expect(exports).not.toMatch(new RegExp(`^export ${name}=`, "m"));
    }
  });

  it("keeps launcher names out of the saved state", async () => {
    const session = await freshSession(target);
    await runBlock(target, session, "export VISIBLE=1; mine() { :; }");
    for (const file of ["exports.bash", "functions.bash", "aliases.bash", "cwd.bash"]) {
      expect(readFileSync(stateFile(session, file), "utf8")).not.toContain("__ws_");
    }
    expect(readFileSync(stateFile(session, "functions.bash"), "utf8")).toContain("mine ()");
  });

  it("shows no launcher work in a trace the line turned on", async () => {
    const session = await freshSession(target);
    const { output } = await runBlock(target, session, "set -x; echo traced");
    expect(output).toContain("echo traced");
    expect(output).not.toContain("__ws_");
  });

  it("lets two blocks of one session run at once, the last to finish winning", async () => {
    const session = await freshSession(target);
    const [slow, quick] = await Promise.all([
      runBlock(target, session, "sleep 0.6; export WINNER=slow"),
      runBlock(target, session, "export WINNER=quick"),
    ]);
    expect([slow.exit.exitCode, quick.exit.exitCode]).toEqual([0, 0]);
    expect((await runBlock(target, session, 'echo "$WINNER"')).output).toBe("slow\r\n");
  });

  it("refuses to run in a closed session", async () => {
    const session = await freshSession(target);
    await target.closeSession(session);
    const { output, exit } = await runBlock(target, session, "echo should not run");
    expect(exit.exitCode).toBe(1);
    expect(output).toContain("session is gone");
  });
});

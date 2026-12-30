import { mkdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { AgentTarget } from "./agentTarget";
import { createLocalTarget } from "./local";
import {
  TemporaryDirectories,
  agentProcessesMentioning,
  finished,
  freshSession,
  outputSoFar,
  runBlock,
  runsAsChildOf,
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

function stateFileVersions(sessionId: string): string[] {
  return ["cwd.bash", "exports.bash", "functions.bash", "aliases.bash"].map((name) => {
    const stats = statSync(stateFile(sessionId, name));
    return `${name} ${stats.ino} ${stats.mtimeMs}`;
  });
}

async function startWaitingBlock(
  sessionId: string,
  line: string,
): Promise<{ release(): Promise<void> }> {
  const block = target.spawnBlock(sessionId, `echo ready; ${line}`, { cols: 200, rows: 40 });
  const output = outputSoFar(block);
  const done = finished(block);
  await waitUntil(() => output().includes("ready"));
  return {
    release: async () => {
      block.write("\r");
      expect((await done).exit).toEqual({ exitCode: 0, signal: null });
    },
  };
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

  it("stops the rest of the line when the program swallows the interrupt", async () => {
    const session = await freshSession(target);
    const block = target.spawnBlock(
      session,
      `bash -c 'trap "exit 0" INT; echo ready; while :; do sleep 0.05; done'; echo rest`,
      { cols: 80, rows: 24 },
    );
    const output = outputSoFar(block);
    const done = finished(block);
    await waitUntil(() => output().includes("ready"));
    block.signal("INT");
    const { exit } = await done;
    expect(output()).not.toContain("rest");
    expect(exit).toEqual({ exitCode: 0, signal: null });
  });

  it("stops the rest of the line when the server stalls right after the interrupt", async () => {
    const session = await freshSession(target);
    stallTheServerAfterEachInterrupt();
    const { output, exit } = await interruptOnceReady(
      session,
      `bash -c 'trap "exit 0" INT; echo ready; while :; do sleep 0.05; done'; echo rest`,
    );
    expect(output).toBe("ready\r\n");
    expect(exit).toEqual({ exitCode: 0, signal: null });
  });

  function stallTheServerAfterEachInterrupt() {
    const kill = process.kill.bind(process);
    const spy = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      kill(pid, signal);
      if (signal === "SIGINT") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
      return true;
    });
    onTestFinished(() => spy.mockRestore());
  }

  it("runs the rest of the line when the line itself traps the interrupt", async () => {
    const session = await freshSession(target);
    const block = target.spawnBlock(
      session,
      `trap : INT; bash -c 'trap "exit 0" INT; echo ready; while :; do sleep 0.05; done'; echo rest`,
      { cols: 80, rows: 24 },
    );
    const output = outputSoFar(block);
    const done = finished(block);
    await waitUntil(() => output().includes("ready"));
    block.signal("INT");
    const { exit } = await done;
    expect(output()).toBe("ready\r\nrest\r\n");
    expect(exit).toEqual({ exitCode: 0, signal: null });
  });

  async function interruptOnceReady(session: string, line: string) {
    const block = target.spawnBlock(session, line, { cols: 80, rows: 24 });
    const output = outputSoFar(block);
    const done = finished(block);
    await waitUntil(() => output().includes("ready"));
    block.signal("INT");
    const { exit } = await done;
    return { output: output(), exit };
  }

  it("runs the rest of the line when a function of the session traps the interrupt", async () => {
    const session = await freshSession(target);
    await runBlock(target, session, "keep_going() { trap : INT; }");
    const { output } = await interruptOnceReady(
      session,
      `keep_going; bash -c 'trap "exit 0" INT; echo ready; while :; do sleep 0.05; done'; echo rest`,
    );
    expect(output).toBe("ready\r\nrest\r\n");
  });

  it("runs the line's own interrupt trap while the line waits for a job", async () => {
    const session = await freshSession(target);
    const { output } = await interruptOnceReady(
      session,
      "trap 'echo trapped' INT; echo ready; sleep 0.5 & wait; echo first $?; wait; echo second $?",
    );
    expect(output).toBe("ready\r\ntrapped\r\nfirst 130\r\nsecond 0\r\n");
  });

  it("runs the line's own exit trap when Interrupt kills its program", async () => {
    const session = await freshSession(target);
    const { output } = await interruptOnceReady(
      session,
      "trap 'sleep 0.2; echo cleaned' EXIT; echo ready; sleep 36.1; echo rest",
    );
    expect(output).toBe("ready\r\ncleaned\r\n");
  });

  it("runs the line's own exit trap once when its program swallows the interrupt", async () => {
    const session = await freshSession(target);
    const { output, exit } = await interruptOnceReady(
      session,
      `trap 'sleep 0.2; echo cleaned' EXIT; bash -c 'trap "exit 0" INT; echo ready; while :; do sleep 0.05; done'; echo rest`,
    );
    expect(output).toBe("ready\r\ncleaned\r\n");
    expect(exit).toEqual({ exitCode: null, signal: "SIGINT" });
  });

  it("lets a subshell finish its own commands after Interrupt and stops the rest of the line", async () => {
    const session = await freshSession(target);
    const { output, exit } = await interruptOnceReady(
      session,
      `( bash -c 'trap "exit 0" INT; echo ready; while :; do sleep 0.05; done'; echo inner ); echo rest`,
    );
    expect(output).toBe("ready\r\ninner\r\n");
    expect(exit).toEqual({ exitCode: 0, signal: null });
  });

  it("stops the line on Interrupt whatever the line set IFS to", async () => {
    const session = await freshSession(target);
    const { output } = await interruptOnceReady(
      session,
      `IFS=_; bash -c 'trap "exit 0" INT; echo ready; while :; do sleep 0.05; done'; echo rest`,
    );
    expect(output).toBe("ready\r\n");
  });

  it("saves state when the program swallows the interrupt", async () => {
    const session = await freshSession(target);
    const directory = directories.make();
    await interruptOnceReady(
      session,
      `cd ${directory}; export SWALLOWED=yes; bash -c 'trap "exit 0" INT; echo ready; while :; do sleep 0.05; done'; cd /`,
    );
    expect((await runBlock(target, session, 'pwd; echo "$SWALLOWED"')).output).toBe(
      `${directory}\r\nyes\r\n`,
    );
  });

  it("shows no launcher work in a trace when Interrupt stops the line", async () => {
    const session = await freshSession(target);
    const block = target.spawnBlock(
      session,
      `set -x; bash -c 'trap "exit 0" INT; echo ready; while :; do sleep 0.05; done'; echo rest`,
      { cols: 80, rows: 24 },
    );
    const output = outputSoFar(block);
    const done = finished(block);
    await waitUntil(() => output().includes("ready"));
    block.signal("INT");
    await done;
    expect(output()).not.toContain("__ws_");
    expect(output()).not.toContain("rest\r\n");
  });

  it("saves state after Interrupt", async () => {
    const session = await freshSession(target);
    const directory = directories.make();
    const block = target.spawnBlock(
      session,
      `cd ${directory}; export INTERRUPTED=button; echo ready; sleep 35.1; echo not reached`,
      { cols: 80, rows: 24 },
    );
    const output = outputSoFar(block);
    const done = finished(block);
    await waitUntil(() => output().includes("ready"));
    block.signal("INT");
    const { exit } = await done;
    expect(exit).toEqual({ exitCode: null, signal: "SIGINT" });
    expect(output()).not.toContain("not reached");
    expect((await runBlock(target, session, 'pwd; echo "$INTERRUPTED"')).output).toBe(
      `${directory}\r\nbutton\r\n`,
    );
  });

  it("saves state when a second Interrupt lands during the save", async () => {
    const session = await freshSession(target);
    const directory = directories.make();
    const block = target.spawnBlock(
      session,
      `cd ${directory}; export INTERRUPTED=twice; echo "shell $$"; sleep 37.1`,
      { cols: 80, rows: 24 },
    );
    const output = outputSoFar(block);
    const done = finished(block);
    await waitUntil(() => /shell \d+\r\n/.test(output()));
    const shell = Number(/shell (\d+)/.exec(output())?.[1]);
    await waitUntil(() => runsAsChildOf(shell, "sleep 37.1"));
    const lockOfAnotherSave = stateFile(session, "lock");
    mkdirSync(lockOfAnotherSave);
    try {
      block.signal("INT");
      await waitUntil(() => runsAsChildOf(shell, "sleep 0.02"));
      block.signal("INT");
    } finally {
      rmSync(lockOfAnotherSave, { recursive: true, force: true });
    }
    const { exit } = await done;
    expect(exit).toEqual({ exitCode: null, signal: "SIGINT" });
    expect((await runBlock(target, session, 'pwd; echo "$INTERRUPTED"')).output).toBe(
      `${directory}\r\ntwice\r\n`,
    );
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

  it("saves the state of a line that sets its own EXIT trap and runs that trap once", async () => {
    const session = await freshSession(target);
    const directory = directories.make();
    const trapped = await runBlock(
      target,
      session,
      `cd ${directory} && export TRAPPED=yes && trap 'echo trap ran' EXIT && false`,
    );
    expect(trapped.exit).toEqual({ exitCode: 1, signal: null });
    expect(trapped.output).toBe("trap ran\r\n");
    const { output } = await runBlock(target, session, 'pwd; echo "$TRAPPED"');
    expect(output).toBe(`${directory}\r\nyes\r\n`);
  });

  it("shows no launcher work in a verbose trace the line turned on", async () => {
    const session = await freshSession(target);
    const { output } = await runBlock(target, session, "set -xv; echo traced");
    expect(output).toContain("echo traced");
    expect(output).not.toContain("__ws_");
  });

  it("shows no launcher work in a trace the line turned on", async () => {
    const session = await freshSession(target);
    const { output } = await runBlock(target, session, "set -x; echo traced");
    expect(output).toContain("echo traced");
    expect(output).not.toContain("__ws_");
  });

  it("keeps what other blocks changed while a long block ran and changed nothing", async () => {
    const session = await freshSession(target);
    const project = directories.make();
    const elsewhere = directories.make();
    await runBlock(target, session, `cd ${project}`);
    const long = await startWaitingBlock(session, "read -r");
    await runBlock(
      target,
      session,
      `cd ${elsewhere} && export FOO=1 && alias later='echo later' && later_function() { echo function; }`,
    );
    const written = stateFileVersions(session);
    await long.release();
    expect(stateFileVersions(session)).toEqual(written);
    const { output } = await runBlock(target, session, 'pwd; echo "$FOO"; later; later_function');
    expect(output).toBe(`${elsewhere}\r\n1\r\nlater\r\nfunction\r\n`);
  });

  it("keeps the changes of two overlapping blocks that change different things", async () => {
    const session = await freshSession(target);
    const slowDirectory = directories.make();
    await runBlock(
      target,
      session,
      "export GONE=1 KEPT=1; alias gone='echo gone'; gone_function() { :; }",
    );
    const slow = await startWaitingBlock(
      session,
      `read -r; cd ${slowDirectory}; export FROM_SLOW=1; unset GONE; unalias gone; slow_function() { echo slow; }`,
    );
    await runBlock(
      target,
      session,
      "export FROM_QUICK=1; alias quick='echo quick'; unset -f gone_function",
    );
    await slow.release();
    const { output } = await runBlock(
      target,
      session,
      'pwd; echo "$FROM_SLOW $FROM_QUICK ${GONE-unset} $KEPT"; quick; slow_function; alias gone 2>/dev/null || echo no alias; declare -F gone_function || echo no function',
    );
    expect(output).toBe(
      `${slowDirectory}\r\n1 1 unset 1\r\nquick\r\nslow\r\nno alias\r\nno function\r\n`,
    );
  });

  it("lets two blocks of one session run at once, the last to set a variable winning", async () => {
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

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BlockSignal } from "../../shared/protocol";
import { textReadLimit } from "../../shared/text-files";
import type { AgentTarget } from "./agentTarget";
import { ControlSockets } from "./controlSockets";
import { shellCommand } from "./shellQuote";
import { createSshTarget } from "./ssh";
import { agentBootstrapCommand } from "./sshBootstrap";
import {
  TemporaryDirectories,
  describeOnTestMachine,
  agentProcessesMentioning,
  finished,
  freshSession,
  outputSoFar,
  runBlock,
  signalAProgram,
  testMachineConfig,
  waitUntil,
} from "./testing";

const testConfig = testMachineConfig;
const directories = new TemporaryDirectories();
const serverHome = directories.make();
const controlSockets = new ControlSockets(serverHome);
const environmentWithoutAgent = { ...process.env, SSH_AUTH_SOCK: undefined };

function sshTarget(alias: string, configFile = testConfig, sockets = controlSockets): AgentTarget {
  return createSshTarget({
    alias,
    configFile,
    controlSockets: sockets,
    env: environmentWithoutAgent,
  });
}

function onTestMachine(command: string): string {
  return execFileSync("ssh", ["-F", testConfig, "-o", "BatchMode=yes", "remote", command], {
    encoding: "utf8",
  });
}

const remoteDirectoriesMade: string[] = [];

async function remoteDirectory(target: AgentTarget): Promise<string> {
  const made = await target.capture({ argv: ["mktemp", "-d"], timeoutMs: 5_000, maxBytes: 1_000 });
  const directory = made.stdout.trim();
  remoteDirectoriesMade.push(directory);
  return directory;
}

function removeRemoteDirectoriesMade(): void {
  const made = remoteDirectoriesMade.splice(0);
  if (made.length > 0) onTestMachine(shellCommand(["rm", "-rf", "--", ...made]));
}

function masterProcessId(sockets: ControlSockets): number {
  const controlPath = sockets.pathFor("remote", testConfig);
  const check = spawnSync(
    "ssh",
    ["-F", testConfig, "-o", `ControlPath=${controlPath}`, "-O", "check", "remote"],
    {
      encoding: "utf8",
    },
  );
  return Number(/pid=(\d+)/.exec(check.stderr)?.[1]);
}

const otherShellsConfig = "/test-ssh/config-other-shells";

const describeWithOtherShells = existsSync(otherShellsConfig)
  ? describe
  : describe.skip.bind(describe);

describeWithOtherShells(
  `accounts whose login shell is fish or tcsh${existsSync(otherShellsConfig) ? "" : `: skipped, ${otherShellsConfig} is absent until the remote container is rebuilt`}`,
  () => {
    it.each([
      ["remote-fish", "demo-fish"],
      ["remote-csh", "demo-csh"],
    ])("%s starts the agent and runs a block", async (alias, user) => {
      const target = sshTarget(alias, otherShellsConfig);
      try {
        await target.connect();
        expect(target.summary()).toMatchObject({ status: "connected", facts: { user } });
        const session = await freshSession(target);
        expect(await runBlock(target, session, 'echo "$USER"; exit 3')).toEqual({
          output: `${user}\r\n`,
          exit: { exitCode: 3, signal: null },
        });
      } finally {
        await target.disconnect();
      }
    });

    it.each(["remote-fish", "remote-csh"])(
      "%s hands a line with quotes, backslashes, history marks, newlines and non-ASCII text to bash as it was",
      async (alias) => {
        const target = sshTarget(alias, otherShellsConfig);
        const line = [
          `printf '<%s>\\n' 'it'\\''s' "double \\"quoted\\"" 'a\\\\b' "$((6 * 7))" '$HOME' ünïcödé ✓`,
          "printf 'one\\ntwo\\none\\n' | awk '!seen[$0]++'",
          "echo 'a\\b' | grep 'a\\\\b'",
          "echo done!",
        ].join("\n");
        try {
          const session = await freshSession(target);
          expect(await runBlock(target, session, line)).toEqual({
            output: [
              "<it's>",
              '<double "quoted">',
              "<a\\\\b>",
              "<42>",
              "<$HOME>",
              "<ünïcödé>",
              "<✓>",
              "one",
              "two",
              "a\\b",
              "done!",
              "",
            ].join("\r\n"),
            exit: { exitCode: 0, signal: null },
          });
        } finally {
          await target.disconnect();
        }
      },
    );
  },
);

describeOnTestMachine("over ssh to the test machine of the compose stack", () => {
  let target: AgentTarget;

  beforeAll(async () => {
    target = sshTarget("remote");
    await target.connect();
  });

  afterAll(async () => {
    await target.disconnect();
    directories.removeAll();
    removeRemoteDirectoriesMade();
  });

  describe("connect", () => {
    it("reports the machine under its alias", () => {
      expect(target.summary()).toMatchObject({
        id: "ssh:remote",
        kind: "ssh",
        label: "remote",
        status: "connected",
        facts: {
          hostname: onTestMachine("uname -n").trim(),
          user: "demo",
          home: "/home/demo",
          completionSources: { bashCompletion: true },
        },
      });
      expect(target.summary().facts?.bashVersion).toMatch(/^5\.2\./);
      expect(target.summary().facts?.commandNames).toContain("git");
    });
  });

  it("measures a folder that holds a closed one as not whole", async () => {
    const directory = await remoteDirectory(target);
    await target.makeDirectory(`${directory}/closed/inner`);
    await target.writeTextFile(`${directory}/five`, "12345", "absent");
    onTestMachine(shellCommand(["chmod", "000", `${directory}/closed`]));
    const measuring = await target.measureFolder(directory);
    const measuringOfClosed = await target.measureFolder(`${directory}/closed`);
    onTestMachine(shellCommand(["chmod", "700", `${directory}/closed`]));
    expect(measuring).toEqual({ measured: true, files: 1, folders: 1, bytes: 5, whole: false });
    expect(measuringOfClosed).toEqual({ measured: false, reason: "denied" });
  });

  describe("a text file", () => {
    const read = async (path: string) => {
      const reading = await target.readTextFile(path);
      if (!reading.done) throw new Error(`${path} was not read: ${reading.failure}`);
      return reading;
    };

    it("of 200 kB is saved in under two seconds and reads back the same", async () => {
      const path = `${await remoteDirectory(target)}/$(id) 'big'\n`;
      const text = "it's $(id)\n".repeat(20_000).slice(0, textReadLimit);
      await target.writeTextFile(path, "small", "absent");
      const { modifiedMs } = await read(path);
      const started = Date.now();
      expect(await target.writeTextFile(path, text, modifiedMs)).toMatchObject({ done: true });
      expect(Date.now() - started).toBeLessThan(2_000);
      expect((await read(path)).text).toBe(text);
    });

    it("is not saved over a file of others, one locked, or in a folder that is", async () => {
      const directory = await remoteDirectory(target);
      const denied = { done: false, failure: "denied" };
      expect(await target.writeTextFile("/etc/hostname", "x")).toEqual(denied);
      expect(await target.writeTextFile("/etc/new", "x", "absent")).toEqual(denied);
      expect(await target.makeDirectory("/etc/new/further")).toEqual(denied);
      expect(await target.readTextFile("/etc/shadow")).toEqual(denied);
      await target.makeDirectory(`${directory}/locked`);
      await target.writeTextFile(`${directory}/locked/file`, "kept", "absent");
      onTestMachine(shellCommand(["chmod", "444", `${directory}/locked/file`]));
      expect(await target.writeTextFile(`${directory}/locked/file`, "x")).toEqual(denied);
      onTestMachine(shellCommand(["chmod", "000", `${directory}/locked`]));
      expect(await target.readTextFile(`${directory}/locked/file`)).toEqual(denied);
      expect(await target.writeTextFile(`${directory}/locked/file`, "x", "absent")).toEqual(denied);
      onTestMachine(shellCommand(["chmod", "700", `${directory}/locked`]));
      expect((await read(`${directory}/locked/file`)).text).toBe("kept");
    });
  });

  describe("a block", () => {
    it("carries the directory and exports of its session into the next block", async () => {
      const session = await freshSession(target);
      const directory = await remoteDirectory(target);
      await runBlock(target, session, `cd ${directory} && export KEPT='a b'`);
      expect((await runBlock(target, session, 'pwd; echo "$KEPT"')).output).toBe(
        `${directory}\r\na b\r\n`,
      );
      expect(await target.sessionCwd(session)).toBe(directory);
    });

    it("shows its output and exit status", async () => {
      const session = await freshSession(target);
      expect(await runBlock(target, session, "echo out; echo err >&2; exit 7")).toEqual({
        output: "out\r\nerr\r\n",
        exit: { exitCode: 7, signal: null },
      });
    });

    it("takes terminal input and follows a resize", async () => {
      const session = await freshSession(target);
      const block = target.spawnBlock(
        session,
        'read -r answer; echo "got:$answer"; read -r; stty size',
        { cols: 80, rows: 24 },
      );
      const output = outputSoFar(block);
      const done = finished(block);
      block.write("hello\r");
      await waitUntil(() => output().includes("got:hello"));
      block.resize({ cols: 101, rows: 41 });
      block.write("\r");
      const { exit } = await done;
      expect(exit.exitCode).toBe(0);
      expect(output()).toContain("41 101\r\n");
    });

    for (const signal of ["INT", "TERM", "HUP", "QUIT"] satisfies BlockSignal[]) {
      it(`passes ${signal} to the remote program`, async () => {
        const session = await freshSession(target);
        const signalled = await signalAProgram(
          target,
          session,
          signal,
          await remoteDirectory(target),
        );
        expect(signalled).toEqual({
          caught: `${signal}\n`,
          stillRunning: false,
          exit: { exitCode: 0, signal: null },
        });
      });
    }

    it("kills a remote program that catches every other signal", async () => {
      const session = await freshSession(target);
      const signalled = await signalAProgram(
        target,
        session,
        "KILL",
        await remoteDirectory(target),
      );
      expect(signalled).toEqual({
        caught: "",
        stillRunning: false,
        exit: { exitCode: null, signal: "SIGKILL" },
      });
    });

    describe("a signal the machine cannot deliver", () => {
      const lineHidingItsLauncher =
        'rm -f -- "$__ws_block_launcher_file"; echo ready; sleep 4; echo survived';

      it("leaves the block running when it is INT", async () => {
        const session = await freshSession(target);
        const block = target.spawnBlock(session, lineHidingItsLauncher, { cols: 80, rows: 24 });
        const output = outputSoFar(block);
        const done = finished(block);
        await waitUntil(() => output().includes("ready"));
        block.signal("INT");
        expect((await done).exit).toEqual({ exitCode: 0, signal: null });
        expect(output()).toContain("survived");
      });

      it("ends the block when it is TERM", async () => {
        const session = await freshSession(target);
        const block = target.spawnBlock(session, lineHidingItsLauncher, { cols: 80, rows: 24 });
        const output = outputSoFar(block);
        const done = finished(block);
        await waitUntil(() => output().includes("ready"));
        block.signal("TERM");
        expect((await done).exit).toEqual({ exitCode: null, signal: "SIGTERM" });
        expect(output()).not.toContain("survived");
      });
    });

    it("passes a signal ahead of a slow request waiting in the agent", async () => {
      const session = await freshSession(target);
      const block = target.spawnBlock(session, "echo ready; sleep 30", { cols: 80, rows: 24 });
      const output = outputSoFar(block);
      const done = finished(block);
      await waitUntil(() => output().includes("ready"));
      const slowRequest = target.capture({ argv: ["sleep", "3"], timeoutMs: 5_000, maxBytes: 10 });
      const signalledAt = Date.now();

      block.signal("TERM");
      await done;

      expect(Date.now() - signalledAt).toBeLessThan(1_500);
      await slowRequest;
    });
  });

  describe("the agent bootstrap", () => {
    function bootstrapOverSsh(remoteCommand: string, input: string): Promise<string> {
      return new Promise((resolve) => {
        const ssh = spawn("ssh", [
          "-F",
          testConfig,
          "-o",
          "BatchMode=yes",
          "-T",
          "remote",
          remoteCommand,
        ]);
        let output = "";
        ssh.stdout.on("data", (chunk: Buffer) => (output += chunk.toString("utf8")));
        ssh.on("close", () => resolve(output));
        ssh.stdin.end(input);
      });
    }

    const script = `${`# ${"x".repeat(78)}\n`.repeat(4096)}while IFS= read -r line; do echo "got:$line"; done\n`;

    it("carries a script larger than a pipe buffer and then the requests", async () => {
      expect(script.length).toBeGreaterThan(256 * 1024);
      expect(await bootstrapOverSsh(agentBootstrapCommand(script), `${script}one\ntwo\n`)).toBe(
        "got:one\ngot:two\n",
      );
    });

    it("works when the login shell is sh", async () => {
      const underSh = shellCommand(["exec", "sh", "-c", agentBootstrapCommand(script)]);
      expect(await bootstrapOverSsh(underSh, `${script}one\n`)).toBe("got:one\n");
    });
  });

  describe("a lost connection", () => {
    it("ends the running block, then reconnects with the session kept", async () => {
      const sockets = new ControlSockets(directories.make());
      const lossy = sshTarget("remote", testConfig, sockets);
      await lossy.connect();
      const session = await freshSession(lossy);
      const directory = await remoteDirectory(lossy);
      await runBlock(lossy, session, `cd ${directory}`);
      const block = lossy.spawnBlock(session, "echo ready; sleep 60", { cols: 80, rows: 24 });
      const output = outputSoFar(block);
      const done = finished(block);
      await waitUntil(() => output().includes("ready"));

      process.kill(masterProcessId(sockets), "SIGKILL");

      expect((await done).exit).toEqual({ exitCode: 255, signal: null });
      expect(output()).toContain("\r\nThe connection to remote was lost.\r\n");
      await waitUntil(() => lossy.summary().status === "disconnected");
      expect((await runBlock(lossy, session, "pwd")).output).toBe(`${directory}\r\n`);
      await lossy.disconnect();
    });

    it("is told as lost even right after a signal", async () => {
      const sockets = new ControlSockets(directories.make());
      const lossy = sshTarget("remote", testConfig, sockets);
      await lossy.connect();
      const session = await freshSession(lossy);
      const block = lossy.spawnBlock(
        session,
        "trap 'echo caught' INT; echo ready; while :; do sleep 0.05; done",
        { cols: 80, rows: 24 },
      );
      const output = outputSoFar(block);
      const done = finished(block);
      await waitUntil(() => output().includes("ready"));
      block.signal("INT");
      await waitUntil(() => output().includes("caught"));

      process.kill(masterProcessId(sockets), "SIGKILL");

      expect((await done).exit).toEqual({ exitCode: 255, signal: null });
      expect(output()).toContain("\r\nThe connection to remote was lost.\r\n");
      await lossy.disconnect();
    });
  });

  describe("a block that exits with 255", () => {
    it("shows the exit code when its last signal was sent a while before", async () => {
      const sockets = new ControlSockets(directories.make());
      const quick = createSshTarget({
        alias: "remote",
        configFile: testConfig,
        controlSockets: sockets,
        env: environmentWithoutAgent,
        signalExitWindowMs: 200,
      });
      await quick.connect();
      const session = await freshSession(quick);
      const block = quick.spawnBlock(
        session,
        "trap 'echo caught' INT; echo ready; read -r; exit 255",
        { cols: 80, rows: 24 },
      );
      const output = outputSoFar(block);
      const done = finished(block);
      await waitUntil(() => output().includes("ready"));
      block.signal("INT");
      await waitUntil(() => output().includes("caught"));
      await new Promise((resolve) => setTimeout(resolve, 400));

      block.write("\r");

      expect((await done).exit).toEqual({ exitCode: 255, signal: null });
      await quick.disconnect();
    });
  });

  describe("disconnect", () => {
    it("leaves no ssh process here and no agent or session on the machine", async () => {
      const sockets = new ControlSockets(directories.make());
      const leaving = sshTarget("remote", testConfig, sockets);
      await leaving.connect();
      const session = await freshSession(leaving);
      const hello = leaving.agent.hello;
      if (!hello) throw new Error("the agent did not say hello");
      const block = leaving.spawnBlock(session, "echo ready; sleep 61.5", { cols: 80, rows: 24 });
      const output = outputSoFar(block);
      const done = finished(block);
      await waitUntil(() => output().includes("ready"));
      expect(onTestMachine(shellCommand(["ls", "-d", hello.runtimeDirectory]))).not.toBe("");

      await leaving.disconnect();

      await done;
      expect(onTestMachine("pgrep -u demo -f '[s]leep 61.5'; true")).toBe("");
      expect(agentProcessesMentioning(sockets.pathFor("remote", testConfig))).toEqual([]);
      const directoriesLeft = onTestMachine(
        `${shellCommand(["ls", "-d", hello.runtimeDirectory, hello.sessionsDirectory])} 2>/dev/null; true`,
      );
      const patternNotMatchingItself = `[${hello.runtimeDirectory[0]}]${hello.runtimeDirectory.slice(1)}`;
      const processesLeft = onTestMachine(
        `${shellCommand(["pgrep", "-u", "demo", "-f", "--", patternNotMatchingItself])}; true`,
      );
      expect(directoriesLeft).toBe("");
      expect(processesLeft).toBe("");
      expect(leaving.summary().status).toBe("disconnected");
    });
  });

  describe("a failure", () => {
    function configBeside(directory: string, entry: string): string {
      const file = join(directory, "config");
      writeFileSync(file, entry);
      return file;
    }

    it("says an unknown alias cannot be reached", async () => {
      const failing = sshTarget("nowhere-at-all");
      await expect(failing.connect()).rejects.toThrow("nowhere-at-all cannot be reached.");
      expect(failing.summary()).toMatchObject({
        status: "failed",
        failure: "nowhere-at-all cannot be reached.",
      });
    });

    it("says a refused key needs a key or an agent", async () => {
      const directory = directories.make();
      execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(directory, "wrong")]);
      const config = configBeside(
        directory,
        [
          "Host wrong-key",
          "  HostName remote",
          "  User demo",
          `  IdentityFile ${join(directory, "wrong")}`,
          "  IdentitiesOnly yes",
          "  UserKnownHostsFile /test-ssh/known_hosts",
          "",
        ].join("\n"),
      );
      const failing = sshTarget("wrong-key", config);
      await expect(failing.connect()).rejects.toThrow(
        "wrong-key refused the login. The server never asks for a password or a passphrase: it needs a key without one, or an ssh agent.",
      );
    });

    it("says how to accept an unknown host key", async () => {
      const directory = directories.make();
      writeFileSync(join(directory, "known_hosts"), "");
      const config = configBeside(
        directory,
        [
          "Host new-key",
          "  HostName remote",
          "  User demo",
          "  IdentityFile /test-ssh/id_ed25519",
          `  UserKnownHostsFile ${join(directory, "known_hosts")}`,
          "",
        ].join("\n"),
      );
      const failing = sshTarget("new-key", config);
      await expect(failing.connect()).rejects.toThrow(
        `The host key of new-key is not known yet. To accept it, connect once from a terminal on the server's machine: ssh -F ${config} new-key`,
      );
    });
  });
});

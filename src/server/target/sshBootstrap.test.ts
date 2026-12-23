import { spawn } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";
import { agentBootstrapCommand, noBashMessage } from "./sshBootstrap";
import { TemporaryDirectories } from "./testing";

const directories = new TemporaryDirectories();

interface ShellRun {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

function runUnderSh(command: string, input: string, env: NodeJS.ProcessEnv): Promise<ShellRun> {
  return runUnder("/bin/sh", command, input, env);
}

function runUnder(
  loginShell: string,
  command: string,
  input: string,
  env: NodeJS.ProcessEnv,
): Promise<ShellRun> {
  return new Promise((resolve) => {
    const shell = spawn(loginShell, ["-c", command], { env });
    let stdout = "";
    let stderr = "";
    shell.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
    shell.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
    shell.on("close", (exitCode) => resolve({ exitCode, stdout, stderr }));
    shell.stdin.on("error", () => undefined);
    shell.stdin.end(input);
  });
}

const echoEveryLine = 'while IFS= read -r line; do printf "echo:%s\\n" "$line"; done\n';

describe("the agent bootstrap command", () => {
  it("runs a script larger than a pipe buffer and serves the input that follows it", async () => {
    const padding = `# ${"x".repeat(78)}\n`.repeat(4096);
    const script = padding + echoEveryLine;
    expect(script.length).toBeGreaterThan(256 * 1024);

    const run = await runUnderSh(agentBootstrapCommand(script), `${script}first\nsecond\n`, {
      PATH: process.env.PATH,
    });

    expect(run).toEqual({ exitCode: 0, stdout: "echo:first\necho:second\n", stderr: "" });
  });

  it("counts the script in bytes whatever the locale", async () => {
    const script = `# ünïcödé ✓ ${"é".repeat(5000)}\n${echoEveryLine}`;

    const run = await runUnderSh(agentBootstrapCommand(script), `${script}after\n`, {
      PATH: process.env.PATH,
      LANG: "C.UTF-8",
      LC_ALL: "C.UTF-8",
    });

    expect(run.stdout).toBe("echo:after\n");
  });

  it("starts the same from a fish login shell", async () => {
    const run = await runUnder(
      "fish",
      agentBootstrapCommand(echoEveryLine),
      `${echoEveryLine}first\n`,
      {
        PATH: process.env.PATH,
        HOME: directories.make(),
      },
    );

    expect(run).toEqual({ exitCode: 0, stdout: "echo:first\n", stderr: "" });
  });

  it("says so plainly when the machine has no bash", async () => {
    const pathWithoutBash = directories.make();

    const run = await runUnderSh(agentBootstrapCommand(echoEveryLine), echoEveryLine, {
      PATH: pathWithoutBash,
    });

    expect(run).toEqual({ exitCode: 127, stdout: "", stderr: `${noBashMessage}\n` });
  });

  it("says so plainly from a fish login shell too", async () => {
    const pathWithoutBash = directories.make();

    const run = await runUnder(
      "/usr/bin/fish",
      agentBootstrapCommand(echoEveryLine),
      echoEveryLine,
      {
        PATH: pathWithoutBash,
        HOME: directories.make(),
      },
    );

    expect(run).toEqual({ exitCode: 127, stdout: "", stderr: `${noBashMessage}\n` });
  });
});

afterAll(() => directories.removeAll());

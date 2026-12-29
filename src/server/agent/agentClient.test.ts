import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startLocalAgent } from "../target/local";
import {
  AgentClient,
  AgentTimeoutError,
  type AgentClientOptions,
  type AgentProcess,
} from "./agentClient";
import { agentShellArguments, feedAgentScript } from "./agentScript";
import { agentProcessFrom } from "./childProcessAgent";
import { UnencodableRequestError, splitFields, takeFields } from "./wire";
import {
  TemporaryDirectories,
  agentProcessesMentioning,
  isRunning,
  waitUntil,
} from "../target/testing";

const clients: AgentClient[] = [];
const directories = new TemporaryDirectories();

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.stop()));
  directories.removeAll();
});

function clientFor(start: () => AgentProcess, options: AgentClientOptions = {}): AgentClient {
  const client = new AgentClient(start, options);
  clients.push(client);
  return client;
}

function startPipedAgent(): AgentProcess {
  const child = spawn("bash", [...agentShellArguments, "-s"], { stdio: "pipe", detached: true });
  feedAgentScript(child.stdin);
  return agentProcessFrom(child);
}

const awkwardFields = [
  "",
  " leading and trailing ",
  "line\nbreak\r\n",
  "quotes ' \" ` and $(touch pwned) ; & | < > * ? [ ] { } ~ # \\ %41 %%",
  "ünïcødé ✓ 🐚",
  "\x01\x02\x1b[31m\x7f",
  "_%",
];

describe("the agent started from its file", () => {
  it("echoes any bytes back unchanged", async () => {
    const client = clientFor(() => startLocalAgent(process.env));
    const reply = await client.request("echo-fields", awkwardFields);
    expect(splitFields(reply)).toEqual(awkwardFields);
  });

  it("hands the worker a field over the argument limit as a file, and removes it after", async () => {
    const client = clientFor(() => startLocalAgent(process.env));
    const long = awkwardFields.join("|").repeat(3_000);
    const reply = await client.request("capture", [
      "",
      "",
      "5000",
      "1000000",
      "cat",
      { asFile: long },
    ]);
    expect(takeFields(reply, 2).rest.toString("utf8")).toBe(long);
    const { runtimeDirectory } = await client.start();
    expect(readdirSync(runtimeDirectory).filter((name) => name.startsWith("field"))).toEqual([]);
  });

  it("answers requests one at a time in order", async () => {
    const client = clientFor(() => startLocalAgent(process.env));
    const replies = await Promise.all(
      Array.from({ length: 20 }, (_, index) => client.request("echo-fields", [String(index)])),
    );
    expect(replies.map((reply) => splitFields(reply)[0])).toEqual(
      Array.from({ length: 20 }, (_, index) => String(index)),
    );
  });

  it("makes a private runtime directory under XDG_RUNTIME_DIR and removes it on exit", async () => {
    const runtimeBase = directories.make();
    const client = clientFor(() =>
      startLocalAgent({ ...process.env, XDG_RUNTIME_DIR: runtimeBase }),
    );
    const hello = await client.start();
    expect(hello.runtimeDirectory.startsWith(`${runtimeBase}/web-shell.`)).toBe(true);
    expect(statSync(hello.runtimeDirectory).mode & 0o777).toBe(0o700);
    expect(existsSync(join(hello.runtimeDirectory, "launcher.bash"))).toBe(true);
    await client.stop();
    expect(existsSync(hello.runtimeDirectory)).toBe(false);
  });

  it("falls back to the temp directory without XDG_RUNTIME_DIR", async () => {
    const temp = directories.make();
    const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: temp };
    delete env.XDG_RUNTIME_DIR;
    const client = clientFor(() => startLocalAgent(env));
    expect((await client.start()).runtimeDirectory.startsWith(`${temp}/web-shell.`)).toBe(true);
  });

  it("refuses an unknown request and stays usable", async () => {
    const client = clientFor(() => startLocalAgent(process.env));
    await expect(client.request("rm-everything")).rejects.toThrow(/unknown request/);
    expect(splitFields(await client.request("echo-fields", ["still here"]))).toEqual([
      "still here",
    ]);
  });

  it("fails a request it cannot encode alone and keeps the agent", async () => {
    const client = clientFor(() => startLocalAgent(process.env));
    const hello = await client.start();
    const processId = client.processId;
    const failure: unknown = await client.request("echo-fields", ["a\0b"]).catch((error) => error);
    expect(client.processId).toBe(processId);
    expect(existsSync(hello.runtimeDirectory)).toBe(true);
    expect(failure).toBeInstanceOf(UnencodableRequestError);
    expect(splitFields(await client.request("echo-fields", ["after"]))).toEqual(["after"]);
    expect(client.generation).toBe(1);
  });

  it("leaves no process behind once stopped", async () => {
    const client = clientFor(() => startLocalAgent(process.env));
    const hello = await client.start();
    const agent = client.processId as number;
    expect(isRunning(agent)).toBe(true);
    await client.stop();
    expect(isRunning(agent)).toBe(false);
    expect(agentProcessesMentioning(hello.runtimeDirectory)).toEqual([]);
  });
});

describe("kept sessions", () => {
  async function resumeAfterInputCutOff(options: AgentClientOptions): Promise<string> {
    const started: AgentProcess[] = [];
    const client = new AgentClient(() => {
      const agent = startLocalAgent(process.env);
      started.push(agent);
      return agent;
    }, options);
    clients.push(client);
    await client.request("open-session", ["ab12"], 20_000);
    const cutOff = started[0] as AgentProcess;
    cutOff.input.end();
    await cutOff.exited;
    return (await client.request("resume-session", ["ab12"], 20_000)).toString();
  }

  it("outlive an agent whose input was cut off, when the client asked to keep them", async () => {
    expect(
      await resumeAfterInputCutOff({ keepSessionsWhenCutOff: true, sessionsInUse: () => ["ab12"] }),
    ).toBe("kept");
  });

  it("go with an agent whose input ended, by default", async () => {
    expect(await resumeAfterInputCutOff({})).toBe("reset");
  });

  it("are found by the next client with the same id, which keeps only the sessions it names", async () => {
    const env = { ...process.env, XDG_RUNTIME_DIR: directories.make() };
    const started: AgentProcess[] = [];
    const before = clientFor(
      () => {
        const agent = startLocalAgent(env);
        started.push(agent);
        return agent;
      },
      { clientId: () => "c0ffee", keepSessionsWhenCutOff: true },
    );
    const sessionsBefore = (await before.start()).sessionsDirectory;
    await before.request("open-session", ["aa01"], 20_000);
    await before.request("open-session", ["aa02"], 20_000);
    (started[0] as AgentProcess).input.end();
    await (started[0] as AgentProcess).exited;

    const after = clientFor(() => startLocalAgent(env), {
      clientId: () => "c0ffee",
      keepSessionsWhenCutOff: true,
      sessionsInUse: () => ["aa01"],
    });

    expect((await after.start()).sessionsDirectory).toBe(sessionsBefore);
    expect((await after.request("resume-session", ["aa01"], 20_000)).toString()).toBe("kept");
    expect(existsSync(join(sessionsBefore, "aa02"))).toBe(false);
  });

  it("of this account left untouched for 30 days are removed when an agent starts", async () => {
    const base = directories.make();
    const abandoned = join(base, "web-shell-sessions.dead01");
    const recent = join(base, "web-shell-sessions.a11ce");
    for (const directory of [abandoned, recent]) {
      mkdirSync(join(directory, "ab12"), { recursive: true });
      writeFileSync(join(directory, "ab12", "exports.bash"), "export SECRET=x\n");
    }
    execFileSync("touch", ["-d", "31 days ago", join(abandoned, "ab12", "exports.bash")]);
    execFileSync("touch", ["-d", "31 days ago", join(abandoned, "ab12"), abandoned]);
    const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: base };
    delete env.XDG_RUNTIME_DIR;

    await clientFor(() => startLocalAgent(env), { clientId: () => "c0ffee" }).start();

    expect(existsSync(abandoned)).toBe(false);
    expect(existsSync(join(recent, "ab12", "exports.bash"))).toBe(true);
  });

  it("are removed once the client stops the agent", async () => {
    const client = clientFor(() => startLocalAgent(process.env));
    await client.start();
    const sessions = realpathSync(join((await client.start()).runtimeDirectory, "sessions"));
    await client.stop();
    expect(existsSync(sessions)).toBe(false);
  });
});

describe("the agent piped into bash -s", () => {
  it("reads its requests from the stdin that carried the script", async () => {
    const client = clientFor(startPipedAgent);
    const hello = await client.start();
    expect(hello.bashVersion).toMatch(/^\d+\.\d+/);
    expect(splitFields(await client.request("echo-fields", awkwardFields))).toEqual(awkwardFields);
    await client.stop();
    expect(existsSync(hello.runtimeDirectory)).toBe(false);
  });
});

describe("timeouts", () => {
  it("lets the agent stop a slow request itself and keeps the same agent", async () => {
    const client = clientFor(() => startLocalAgent(process.env));
    const hello = await client.start();
    const processId = client.processId;
    await client.request("open-session", ["ab12"], 20_000);
    appendFileSync(join(hello.runtimeDirectory, "sessions/ab12/aliases.bash"), "sleep 31.5\n");
    const started = Date.now();
    await expect(client.request("session-cwd", ["ab12"], 500)).rejects.toBeInstanceOf(
      AgentTimeoutError,
    );
    expect(Date.now() - started).toBeLessThan(2_500);
    await waitUntil(() => agentProcessesMentioning("sleep 31.5").length === 0);
    expect(splitFields(await client.request("echo-fields", ["after"]))).toEqual(["after"]);
    expect(client.processId).toBe(processId);
    expect(client.generation).toBe(1);
  });

  it("ends a capture at the request deadline and leaves nothing running", async () => {
    const client = clientFor(() => startLocalAgent(process.env));
    const reply = await client.request("capture", ["", "", "60000", "100", "sleep", "32.5"], 800);
    expect(splitFields(reply).slice(0, 2)).toEqual(["124", "1"]);
    expect(agentProcessesMentioning("sleep 32.5")).toEqual([]);
  });

  it("restarts an agent that gives no reply at all", async () => {
    const client = clientFor(() => startLocalAgent(process.env), { graceMs: 200 });
    const first = await client.start();
    const stuckProcess = client.processId as number;
    process.kill(stuckProcess, "SIGSTOP");
    await expect(client.request("echo-fields", ["lost"], 300)).rejects.toBeInstanceOf(
      AgentTimeoutError,
    );
    expect(splitFields(await client.request("echo-fields", ["fresh"]))).toEqual(["fresh"]);
    expect(client.generation).toBe(2);
    expect(client.processId).not.toBe(stuckProcess);
    await waitUntil(() => !isRunning(stuckProcess));
    expect(agentProcessesMentioning(first.runtimeDirectory)).toEqual([]);
    await waitUntil(() => !existsSync(first.runtimeDirectory));
  });
});

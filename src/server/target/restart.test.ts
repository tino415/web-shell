import { existsSync, realpathSync, statSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AgentTimeoutError } from "../agent/agentClient";
import { AgentTarget } from "./agentTarget";
import { createLocalTarget, spawnLocalBlock, startLocalAgent } from "./local";
import { TemporaryDirectories, freshSession, isRunning, runBlock, waitUntil } from "./testing";

const targets: AgentTarget[] = [];
const directories = new TemporaryDirectories();

afterEach(async () => {
  await Promise.all(targets.splice(0).map((target) => target.disconnect()));
  directories.removeAll();
});

async function connectedTarget(): Promise<AgentTarget> {
  const target = createLocalTarget({ agent: { graceMs: 200 } });
  targets.push(target);
  await target.connect();
  return target;
}

async function restartAfterTimeout(target: AgentTarget): Promise<void> {
  const stuck = target.agent.processId as number;
  process.kill(stuck, "SIGSTOP");
  await expect(target.agent.request("echo-fields", ["lost"], 300)).rejects.toBeInstanceOf(
    AgentTimeoutError,
  );
  await waitUntil(() => !isRunning(stuck));
}

async function crash(target: AgentTarget): Promise<void> {
  const agent = target.agent.processId as number;
  // bash can miss a trapped signal that lands just as its read starts, so the signal is repeated.
  await waitUntil(() => {
    if (!isRunning(agent)) return true;
    terminateIfStillThere(agent);
    return false;
  });
}

function terminateIfStillThere(pid: number): void {
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
}

describe("a block after the agent restarted", () => {
  it("waits for a new agent once a request timed out", async () => {
    const target = await connectedTarget();
    const session = await freshSession(target);
    await restartAfterTimeout(target);
    expect(await runBlock(target, session, "echo ran")).toEqual({
      output: "ran\r\n",
      exit: { exitCode: 0, signal: null },
    });
  });

  it("waits for a new agent once the agent died", async () => {
    const target = await connectedTarget();
    const session = await freshSession(target);
    await crash(target);
    expect(await runBlock(target, session, "echo ran")).toEqual({
      output: "ran\r\n",
      exit: { exitCode: 0, signal: null },
    });
  });
});

describe("the status of a target whose agent died", () => {
  it("turns disconnected at once, then connecting and connected with the next block", async () => {
    const target = await connectedTarget();
    const session = await freshSession(target);
    const statuses: string[] = [];
    target.onStatusChange((summary) => statuses.push(summary.status));

    await crash(target);
    await waitUntil(() => statuses.length > 0);
    expect(statuses).toEqual(["disconnected"]);

    await runBlock(target, session, "true");
    expect(statuses).toEqual(["disconnected", "connecting", "connected"]);
    expect(target.summary().status).toBe("connected");
  });

  it("is failed with the reason when the agent cannot be started again", async () => {
    let startable = true;
    const target = new AgentTarget(
      { id: "flaky", kind: "local", label: "flaky" },
      {
        startAgent: () => {
          if (!startable) throw new Error("flaky cannot be reached.");
          return startLocalAgent(process.env);
        },
        spawnUnderTerminal: (argv, size) => spawnLocalBlock(argv, size, process.env),
      },
    );
    targets.push(target);
    await target.connect();
    const session = await freshSession(target);
    await crash(target);
    startable = false;

    const ran = await runBlock(target, session, "true");

    expect(ran.output).toBe("web-shell: flaky cannot be reached.\r\n");
    expect(target.summary()).toMatchObject({
      status: "failed",
      failure: "flaky cannot be reached.",
    });
  });
});

describe("a session after the agent restarted", () => {
  it("keeps its directory and exports", async () => {
    const target = await connectedTarget();
    const session = await freshSession(target);
    const directory = directories.make();
    await runBlock(target, session, `cd ${directory} && export KEPT=yes`);
    await restartAfterTimeout(target);
    expect((await runBlock(target, session, 'pwd; echo "$KEPT"')).output).toBe(
      `${directory}\r\nyes\r\n`,
    );
    expect(await target.sessionCwd(session)).toBe(directory);
  });

  it("is gone after a clean disconnect", async () => {
    const target = await connectedTarget();
    await freshSession(target);
    const sessions = realpathSync(`${target.agent.hello?.runtimeDirectory}/sessions`);
    expect(statSync(sessions).mode & 0o777).toBe(0o700);
    await target.disconnect();
    expect(existsSync(sessions)).toBe(false);
  });
});

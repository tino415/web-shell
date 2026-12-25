import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BlockSignal } from "../../shared/protocol";
import { AgentTarget } from "./agentTarget";
import { startLocalAgent } from "./local";
import { TerminalBlock, openTerminal } from "./terminalBlock";
import {
  TemporaryDirectories,
  finished,
  freshSession,
  outputSoFar,
  signalAProgram,
  waitUntil,
} from "./testing";

const directories = new TemporaryDirectories();
let target: AgentTarget;

beforeAll(async () => {
  target = new AgentTarget(
    { id: "agent-signals", kind: "local", label: "agent signals" },
    {
      startAgent: () => startLocalAgent(process.env),
      spawnUnderTerminal: (argv, size, signals) =>
        new TerminalBlock(openTerminal(argv, size, process.env), {
          deliverSignal: (signal) => void signals.throughAgent(signal),
        }),
    },
  );
  await target.connect();
});

afterAll(async () => {
  await target.disconnect();
  directories.removeAll();
});

describe("a signal sent through the agent", () => {
  for (const signal of ["INT", "TERM", "HUP", "QUIT"] satisfies BlockSignal[]) {
    it(`reaches the foreground program as ${signal}`, async () => {
      const session = await freshSession(target);
      const signalled = await signalAProgram(target, session, signal, directories.make());
      expect(signalled).toEqual({
        caught: `${signal}\n`,
        stillRunning: false,
        exit: { exitCode: 0, signal: null },
      });
    });
  }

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

  it("kills a program that catches every other signal", async () => {
    const session = await freshSession(target);
    const signalled = await signalAProgram(target, session, "KILL", directories.make());
    expect(signalled).toEqual({
      caught: "",
      stillRunning: false,
      exit: { exitCode: null, signal: "SIGKILL" },
    });
  });

  it("reaches a block that was not up yet when it was sent", async () => {
    const slowToStart = new AgentTarget(
      { id: "slow-blocks", kind: "local", label: "slow blocks" },
      {
        startAgent: () => startLocalAgent(process.env),
        spawnUnderTerminal: (argv, size, signals) =>
          new TerminalBlock(
            openTerminal(
              ["sh", "-c", 'sleep 0.5; exec "$@"', "slow-start", ...argv],
              size,
              process.env,
            ),
            { deliverSignal: (signal) => void signals.throughAgent(signal) },
          ),
      },
    );
    try {
      const session = await freshSession(slowToStart);
      const block = slowToStart.spawnBlock(session, "sleep 20; echo finished", {
        cols: 80,
        rows: 24,
      });
      const done = finished(block);

      block.signal("INT");

      expect(await done).toEqual({ output: "", exit: { exitCode: null, signal: "SIGINT" } });
    } finally {
      await slowToStart.disconnect();
    }
  });

  it("fails for a block the agent never launched", async () => {
    await expect(target.agent.request("signal-block", ["ab12", "TERM"])).rejects.toThrow(
      /the block is not running/,
    );
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BlockSignal } from "../../shared/protocol";
import { AgentTarget } from "./agentTarget";
import { startLocalAgent } from "./local";
import { TerminalBlock, openTerminal } from "./terminalBlock";
import { TemporaryDirectories, freshSession, signalAProgram } from "./testing";

const directories = new TemporaryDirectories();
let target: AgentTarget;

beforeAll(async () => {
  target = new AgentTarget(
    { id: "agent-signals", kind: "local", label: "agent signals" },
    {
      startAgent: () => startLocalAgent(process.env),
      spawnUnderTerminal: (argv, size, signalThroughAgent) =>
        new TerminalBlock(openTerminal(argv, size, process.env), {
          deliverSignal: (signal) => void signalThroughAgent(signal),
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

  it("kills a program that catches every other signal", async () => {
    const session = await freshSession(target);
    const signalled = await signalAProgram(target, session, "KILL", directories.make());
    expect(signalled).toEqual({
      caught: "",
      stillRunning: false,
      exit: { exitCode: null, signal: "SIGKILL" },
    });
  });

  it("fails for a block the agent never launched", async () => {
    await expect(target.agent.request("signal-block", ["ab12", "TERM"])).rejects.toThrow(
      /the block is not running/,
    );
  });
});

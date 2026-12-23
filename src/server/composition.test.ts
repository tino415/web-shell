import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { composeServerParts } from "./composition";
import { loadConfig } from "./config";
import type { AgentTarget } from "./target/agentTarget";

test("the local machine is shown under the configured name", () => {
  const config = loadConfig({ WEB_SHELL_HOME: "/nonexistent", WEB_SHELL_MACHINE_NAME: "laptop" });

  const [local] = composeServerParts(config).targets;

  expect(local?.summary().label).toBe("laptop");
});

test("every host of the ssh config is offered as a machine, not yet connected", () => {
  const directory = mkdtempSync(join(tmpdir(), "web-shell-ssh-config-"));
  const sshConfig = join(directory, "config");
  writeFileSync(sshConfig, "Host alpha\n  HostName alpha.invalid\nHost * beta\n");
  const config = loadConfig({ WEB_SHELL_HOME: "/nonexistent", WEB_SHELL_SSH_CONFIG: sshConfig });

  const [, ...remote] = composeServerParts(config).targets.map((target) => target.summary());

  expect(remote).toEqual([
    { id: "ssh:alpha", kind: "ssh", label: "alpha", status: "disconnected" },
    { id: "ssh:beta", kind: "ssh", label: "beta", status: "disconnected" },
  ]);
  rmSync(directory, { recursive: true });
});

test("the agent of a machine finds the same session directory after a server restart", async () => {
  const home = mkdtempSync(join(tmpdir(), "web-shell-home-"));
  const config = loadConfig({ WEB_SHELL_HOME: home, WEB_SHELL_SSH_CONFIG: "/dev/null" });
  const sessionsDirectoryOfANewServer = async () => {
    const [local] = composeServerParts(config).targets as AgentTarget[];
    const hello = await local!.agent.start();
    await local!.disconnect();
    return hello.sessionsDirectory;
  };

  expect(await sessionsDirectoryOfANewServer()).toBe(await sessionsDirectoryOfANewServer());
  rmSync(home, { recursive: true });
});

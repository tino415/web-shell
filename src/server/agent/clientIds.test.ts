import { statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { TemporaryDirectories } from "../target/testing";
import { AgentClientIds } from "./clientIds";

const directories = new TemporaryDirectories();

afterEach(() => directories.removeAll());

describe("AgentClientIds", () => {
  it("gives a machine the same id after a server restart", () => {
    const home = directories.make();
    expect(new AgentClientIds(home).idFor("ssh:build")).toBe(
      new AgentClientIds(home).idFor("ssh:build"),
    );
  });

  it("gives every machine an id of its own, made of what the agent accepts", () => {
    const ids = new AgentClientIds(directories.make());
    expect(ids.idFor("ssh:build")).not.toBe(ids.idFor("ssh:other"));
    expect(ids.idFor("ssh:build")).toMatch(/^[0-9a-f]{32}$/);
  });

  it("differs for another server home", () => {
    expect(new AgentClientIds(directories.make()).idFor("local")).not.toBe(
      new AgentClientIds(directories.make()).idFor("local"),
    );
  });

  it("keeps its seed readable by the owner alone", () => {
    const home = directories.make();
    new AgentClientIds(home).idFor("local");
    expect(statSync(join(home, "agent-client-seed")).mode & 0o777).toBe(0o600);
  });
});

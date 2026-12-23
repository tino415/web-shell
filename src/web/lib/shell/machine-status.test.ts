import { describe, expect, it } from "vitest";
import type { TargetSummary } from "../../../shared/machine";
import { machineStatus } from "./machine-status";

const remote: TargetSummary = { id: "ssh:far", kind: "ssh", label: "far", status: "disconnected" };

describe("machineStatus", () => {
  it("names each status in plain words", () => {
    expect(machineStatus(remote).words).toBe("Not connected");
    expect(machineStatus({ ...remote, status: "connecting" }).words).toBe("Connecting…");
    expect(machineStatus({ ...remote, status: "connected" }).words).toBe("Connected");
  });

  it("shows the server's failure sentence in full", () => {
    const failure =
      "The host key of far is not known yet. To accept it, connect once from a terminal on the server's machine: ssh far";
    expect(machineStatus({ ...remote, status: "failed", failure })).toEqual({
      state: "failed",
      words: "Could not connect",
      failure,
    });
  });

  it("is connecting while a session is being started on it", () => {
    expect(machineStatus({ ...remote, status: "failed", failure: "old" }, true)).toEqual({
      state: "connecting",
      words: "Connecting…",
    });
  });

  it("keeps the reason a session could not start on a connected machine", () => {
    expect(machineStatus({ ...remote, status: "connected" }, false, "no such folder")).toEqual({
      state: "connected",
      words: "Connected",
      failure: "no such folder",
    });
  });
});

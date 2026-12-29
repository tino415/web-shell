import { describe, expect, it } from "vitest";
import type { TargetSummary } from "../../../shared/machine";
import { pathOnTarget, splitMachine, withMachine } from "./machine-path";

const local: TargetSummary = { id: "local", kind: "local", label: "box", status: "connected" };
const nas: TargetSummary = { id: "ssh:nas", kind: "ssh", label: "nas", status: "connected" };

describe("the machine in front of a path", () => {
  it.each([
    ["/etc/hosts", undefined, "/etc/hosts"],
    ["/nas:/etc/hosts", "nas", "/etc/hosts"],
    ["/nas:/", "nas", "/"],
    ["/nas:", "nas", "/"],
    ["/fe80::1:/etc", "fe80::1", "/etc"],
    ["/nas:notes", undefined, "/nas:notes"],
    ["/srv/nas:/etc", undefined, "/srv/nas:/etc"],
    ["/nas:/a\nb", "nas", "/a\nb"],
    ["/:/etc", undefined, "/:/etc"],
  ])("of %j is %s", (whole, machine, path) => {
    expect(splitMachine(whole)).toEqual(machine === undefined ? { path } : { machine, path });
  });

  it("is put back where it was", () => {
    expect(withMachine(splitMachine("/nas:/etc/hosts"))).toBe("/nas:/etc/hosts");
    expect(withMachine(splitMachine("/etc/hosts"))).toBe("/etc/hosts");
  });
});

describe("a path on a target", () => {
  it("names the machine only of an ssh target", () => {
    expect(pathOnTarget(local, "/etc/hosts")).toBe("/etc/hosts");
    expect(pathOnTarget(nas, "/etc/hosts")).toBe("/nas:/etc/hosts");
  });

  it("is refused when it would be read as a path on another machine", () => {
    expect(pathOnTarget(local, "/nas:/etc/hosts")).toBeUndefined();
    expect(pathOnTarget({ ...nas, label: "a/b" }, "/etc/hosts")).toBeUndefined();
  });
});

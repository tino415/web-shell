import { describe, expect, it } from "vitest";
import { expandFileName, folderForMinibuffer, splitAtLastSegment } from "./file-paths";

const home = "/home/user";

describe("expandFileName", () => {
  it.each([
    ["~", "/x", "/home/user"],
    ["~/src", "/x", "/home/user/src"],
    ["notes.txt", "/home/user/src", "/home/user/src/notes.txt"],
    ["../a", "/home/user/src", "/home/user/a"],
    ["./b/", "~/src", "/home/user/src/b"],
    ["/etc//hosts", "/x", "/etc/hosts"],
    ["/..", "/x", "/"],
    ["", "/etc", "/etc"],
  ])("expands %s from %s to %s", (name, directory, expected) => {
    expect(expandFileName(name, directory, home)).toBe(expected);
  });

  it("`/nas:/../etc/hosts` stays `/nas:/etc/hosts`", () => {
    expect(expandFileName("/nas:/../etc/hosts", "/x", home)).toBe("/nas:/etc/hosts");
  });

  it.each([
    ["/tmp/../nas:/etc/hosts", "/x"],
    ["../nas:/etc/hosts", "/tmp"],
    ["/./nas:", "/x"],
  ])("refuses %s from %s, a local path that would read as one on a machine", (name, directory) => {
    expect(() => expandFileName(name, directory, home)).toThrow(
      "is on this machine, but its name reads as a path on nas",
    );
  });

  it.each([
    ["../../../etc/hosts", "/nas:/srv", "/nas:/etc/hosts"],
    ["hosts", "/nas:/", "/nas:/hosts"],
    ["hosts", "/nas:", "/nas:/hosts"],
    ["/etc/hosts", "/nas:/srv", "/etc/hosts"],
    ["/nas:", "/x", "/nas:/"],
  ])("expands %s from %s on a machine to %s", (name, directory, expected) => {
    expect(expandFileName(name, directory, home)).toBe(expected);
  });
});

describe("a folder written for the minibuffer", () => {
  it.each([
    ["/home/user/src", "~/src/"],
    ["/home/user", "~/"],
    ["~", "~/"],
    ["/etc", "/etc/"],
    ["/", "/"],
    ["/nas:/etc", "/nas:/etc/"],
    ["/nas:/", "/nas:/"],
    ["/nas:/home/user/src", "/nas:/home/user/src/"],
  ])("%s is %s", (folder, expected) => {
    expect(folderForMinibuffer(folder, home)).toBe(expected);
  });

  it("keeps its whole path while the home folder is not known", () => {
    expect(folderForMinibuffer("/home/user/src", undefined)).toBe("/home/user/src/");
  });
});

describe("the input split at its last segment", () => {
  it.each([
    ["~/sr", "~/", "sr"],
    ["notes", "", "notes"],
    ["/etc/", "/etc/", ""],
    ["/nas:/e", "/nas:/", "e"],
    ["/nas:/etc/", "/nas:/etc/", ""],
    ["/nas:", "/", "nas:"],
  ])("%s", (input, folderPart, segment) => {
    expect(splitAtLastSegment(input)).toEqual({ folderPart, segment });
  });
});

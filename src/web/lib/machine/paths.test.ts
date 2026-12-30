import { describe, expect, it } from "vitest";
import {
  abbreviateHome,
  asDirectory,
  baseName,
  expandHome,
  extensionOf,
  isInside,
  joinPath,
  parentOf,
} from "./paths";

describe("paths", () => {
  it.each([
    ["/home/x", "notes.md", "/home/x/notes.md"],
    ["/home/x/", "notes.md", "/home/x/notes.md"],
    ["/", "etc", "/etc"],
  ])("joinPath(%s, %s) is %s", (directory, name, expected) => {
    expect(joinPath(directory, name)).toBe(expected);
  });

  it.each([
    ["/home/x/notes.md", "/home/x"],
    ["/home/x/", "/home"],
    ["/etc", "/"],
    ["/", "/"],
  ])("parentOf(%s) is %s", (path, expected) => {
    expect(parentOf(path)).toBe(expected);
  });

  it.each([
    ["/home/x/notes.md", "notes.md"],
    ["/home/x/", "x"],
    ["/", ""],
  ])("baseName(%s) is %s", (path, expected) => {
    expect(baseName(path)).toBe(expected);
  });

  it.each([
    ["/home/x/notes.MD", "md"],
    ["/home/x/archive.tar.gz", "gz"],
    ["/home/x/Makefile", ""],
    ["/home/x/.bashrc", ""],
    ["/home/x/.config.json", "json"],
    ["/home/x.d/readme", ""],
  ])("extensionOf(%s) is %s", (path, expected) => {
    expect(extensionOf(path)).toBe(expected);
  });

  it.each([
    ["/home/x/notes", "/home/x", "~/notes"],
    ["/home/x", "/home/x", "~"],
    ["/home/x/notes", "/home/x/", "~/notes"],
    ["/home/xy/notes", "/home/x", "/home/xy/notes"],
    ["/etc", "/home/x", "/etc"],
    ["/nas:/home/x/notes", "/home/x", "/nas:/home/x/notes"],
    ["/nas:/etc", "/", "/nas:/etc"],
  ])("abbreviateHome(%s, %s) is %s", (path, home, expected) => {
    expect(abbreviateHome(path, home)).toBe(expected);
  });

  it.each([
    ["~/notes", "/home/x", "/home/x/notes"],
    ["~", "/home/x", "/home/x"],
    ["~/notes", "/home/x/", "/home/x/notes"],
    ["/etc/~", "/home/x", "/etc/~"],
    ["~other/notes", "/home/x", "~other/notes"],
  ])("expandHome(%s, %s) is %s", (path, home, expected) => {
    expect(expandHome(path, home)).toBe(expected);
  });

  it.each([
    ["/home/x", "/home/x/"],
    ["/home/x//", "/home/x/"],
    ["/", "/"],
  ])("asDirectory(%s) is %s", (path, expected) => {
    expect(asDirectory(path)).toBe(expected);
  });

  it.each([
    ["/home/x/notes", "/home/x", true],
    ["/home/x", "/home/x", true],
    ["/home/x/", "/home/x", true],
    ["/home/xy", "/home/x", false],
    ["/home", "/home/x", false],
    ["/etc", "/", true],
  ])("isInside(%s, %s) is %s", (path, directory, expected) => {
    expect(isInside(path, directory)).toBe(expected);
  });
});

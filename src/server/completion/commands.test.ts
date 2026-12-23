import { describe, expect, test } from "vitest";
import { rankCommandNames } from "./commands";

describe("rankCommandNames", () => {
  const names = ["agit", "gimp", "git", "git-lfs", "gitk", "legit", "ls"];

  test("prefix matches come before substring matches, alphabetical without a ranking", () => {
    expect(rankCommandNames(names, "git", new Map())).toEqual([
      "git",
      "git-lfs",
      "gitk",
      "agit",
      "legit",
    ]);
  });

  test("the commands run most often come first within each group", () => {
    const timesRun = new Map([
      ["gitk", 3],
      ["legit", 5],
      ["git", 1],
    ]);
    expect(rankCommandNames(names, "git", timesRun)).toEqual([
      "gitk",
      "git",
      "git-lfs",
      "legit",
      "agit",
    ]);
  });

  test("an empty prefix gives every command, ranked first, then the everyday ones", () => {
    expect(rankCommandNames(names, "", new Map([["ls", 2]]))).toEqual([
      "ls",
      "git",
      "agit",
      "gimp",
      "git-lfs",
      "gitk",
      "legit",
    ]);
  });

  test("on a fresh machine the everyday commands open the list, in their own order", () => {
    const machine = ["aarch64-linux-gnu-addr2line", "awk", "cat", "cd", "git", "ls", "zip"];
    expect(rankCommandNames(machine, "", new Map())).toEqual([
      "cd",
      "ls",
      "cat",
      "git",
      "aarch64-linux-gnu-addr2line",
      "awk",
      "zip",
    ]);
    expect(rankCommandNames(machine, "", new Map([["zip", 1]]))[0]).toBe("zip");
  });

  test("names that start with a letter come before keywords made of signs, whatever their case", () => {
    const shellNames = ["!", ".", ":", "Xvfb", "[", "[[", "]]", "cat", "ls", "{"];
    expect(rankCommandNames(shellNames, "", new Map())).toEqual([
      "ls",
      "cat",
      "Xvfb",
      "!",
      ".",
      ":",
      "[",
      "[[",
      "]]",
      "{",
    ]);
  });
});

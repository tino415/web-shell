import { describe, expect, test } from "vitest";
import { unquoteWord } from "../../shared/shell";
import { isShownFor, spellPath, splitAtWordbreak, splitPath } from "./paths";

describe("spellPath", () => {
  test.each([
    ["file.txt", "file.txt"],
    ["my file.txt", "'my file.txt'"],
    ["it's.txt", "'it'\\''s.txt'"],
    ["sub/", "sub/"],
    ["sp ace/", "'sp ace/'"],
    ["-dash.txt", "./-dash.txt"],
    ["-n x", "'./-n x'"],
    ["~/", "~/"],
    ["~/my dir/", "~/'my dir/'"],
    ["~user", "'~user'"],
    ["$HOME", "'$HOME'"],
  ])("%j is inserted as %j", (path, spelled) => {
    expect(spellPath(path)).toBe(spelled);
  });

  test("an unquoted spelling of a plain path gives the path back", () => {
    for (const path of ["my file.txt", "it's.txt", 'a"b', "back\\slash", "tab\there"]) {
      expect(unquoteWord(spellPath(path))).toBe(path);
    }
  });
});

test("splitPath", () => {
  expect(splitPath("src/ma")).toEqual({ directory: "src/", base: "ma" });
  expect(splitPath("ma")).toEqual({ directory: "", base: "ma" });
  expect(splitPath("/")).toEqual({ directory: "/", base: "" });
});

test("hidden names show only for a typed dot", () => {
  expect(isShownFor(".git", "")).toBe(false);
  expect(isShownFor(".git", ".g")).toBe(true);
  expect(isShownFor("src", "")).toBe(true);
});

test("splitAtWordbreak", () => {
  expect(splitAtWordbreak("--file=./sr")).toEqual({ prefix: "--file=", rest: "./sr" });
  expect(splitAtWordbreak("host:/tm")).toEqual({ prefix: "host:", rest: "/tm" });
  expect(splitAtWordbreak("plain")).toEqual({ prefix: "", rest: "plain" });
});

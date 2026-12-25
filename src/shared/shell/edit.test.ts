import { describe, expect, test } from "vitest";
import { appendWord, applyCandidate, parseLine, removeToken, replaceToken } from "./index";

const tokenAt = (line: string, index: number) => parseLine(line).tokens[index]!;

describe("replaceToken", () => {
  test("puts the new raw text in the token's place and the cursor after it", () => {
    const line = "git chekout main";
    expect(replaceToken(line, tokenAt(line, 1), "checkout")).toEqual({
      line: "git checkout main",
      cursor: 12,
    });
  });

  test("keeps quoting of the new text as given", () => {
    const line = "cat a";
    expect(replaceToken(line, tokenAt(line, 1), "'my file'").line).toBe("cat 'my file'");
  });
});

describe("removeToken", () => {
  test.each([
    ["ls -l -a", 1, "ls -a", 3],
    ["ls -l -a", 0, "-l -a", 0],
    ["ls -l -a", 2, "ls -l", 5],
    ["ls -l -a ", 2, "ls -l ", 6],
    ["ls", 0, "", 0],
    ["ls|grep x", 1, "ls grep x", 3],
    ["echo hi>out", 2, "echo hi out", 8],
    ["echo hi >out", 3, "echo hi >", 9],
  ])("from %j token %i gives %j", (line, index, expected, cursor) => {
    expect(removeToken(line, tokenAt(line, index))).toEqual({ line: expected, cursor });
  });
});

describe("appendWord", () => {
  test.each([
    ["", "ls", "ls"],
    ["ls", "-l", "ls -l"],
    ["ls ", "-l", "ls -l"],
    ["ls |", "grep", "ls | grep"],
    ["cat my\\ ", "README.md", "cat my\\  README.md"],
    ["cat my\u00a0", "README.md", "cat my\u00a0 README.md"],
    ["cat a &&\n", "ls", "cat a &&\nls"],
  ])("%j plus %j gives %j", (line, raw, expected) => {
    expect(appendWord(line, raw)).toEqual({ line: expected, cursor: expected.length });
  });
});

describe("applyCandidate", () => {
  test("replaces the range and appends a space", () => {
    expect(
      applyCandidate(
        "git ch",
        { replaceStart: 4, replaceEnd: 6 },
        { insertText: "checkout", appendSpace: true },
      ),
    ).toEqual({ line: "git checkout ", cursor: 13 });
  });

  test("steps over a space already there instead of adding one", () => {
    expect(
      applyCandidate(
        "git ch main",
        { replaceStart: 4, replaceEnd: 6 },
        { insertText: "checkout", appendSpace: true },
      ),
    ).toEqual({ line: "git checkout main", cursor: 13 });
  });

  test("leaves the cursor at the end of a directory without a space", () => {
    expect(
      applyCandidate(
        "cd /us",
        { replaceStart: 3, replaceEnd: 6 },
        { insertText: "/usr/", appendSpace: false },
      ),
    ).toEqual({ line: "cd /usr/", cursor: 8 });
  });

  test("inserts at the cursor when the range is empty", () => {
    expect(
      applyCandidate(
        "ls  -l",
        { replaceStart: 3, replaceEnd: 3 },
        { insertText: "-a", appendSpace: true },
      ),
    ).toEqual({ line: "ls -a -l", cursor: 6 });
  });

  test("a range outside the line is clamped", () => {
    expect(
      applyCandidate(
        "ls",
        { replaceStart: 5, replaceEnd: 9 },
        { insertText: "x", appendSpace: false },
      ),
    ).toEqual({ line: "lsx", cursor: 3 });
  });
});

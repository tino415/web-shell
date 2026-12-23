import { describe, expect, test } from "vitest";
import { parseLine } from "../../../shared/shell";
import {
  insertLiteralWord,
  insertOperator,
  removeTokenBeforeCursor,
  replaceTokenKeepingCursor,
  replaceWordAtCursor,
  withGapAtCursor,
  withoutTrailingGap,
  wordAtCursor,
} from "./line-edits";

const atEnd = (line: string) => ({ line, cursor: line.length });
const tokenAt = (line: string, index: number) => parseLine(line).tokens[index]!;

describe("wordAtCursor", () => {
  test.each([
    ["git ch", 6, { start: 4, end: 6, raw: "ch" }],
    ["git ", 4, { start: 4, end: 4, raw: "" }],
    ["", 0, { start: 0, end: 0, raw: "" }],
    ["git checkout", 6, { start: 4, end: 6, raw: "ch" }],
  ])("in %j at %i is %j", (line, cursor, expected) => {
    expect(wordAtCursor({ line, cursor })).toEqual(expected);
  });
});

describe("replaceWordAtCursor", () => {
  test("replaces the word being built with what the filter holds", () => {
    expect(replaceWordAtCursor(atEnd("git ch"), "che")).toEqual(atEnd("git che"));
  });

  test("starts a word after a space", () => {
    expect(replaceWordAtCursor(atEnd("git "), "c")).toEqual(atEnd("git c"));
  });

  test("a trailing space ends the word", () => {
    expect(replaceWordAtCursor(atEnd("git ch"), "checkout ")).toEqual(atEnd("git checkout "));
  });

  test("keeps the rest of the line after the cursor", () => {
    expect(replaceWordAtCursor({ line: "git c main", cursor: 5 }, "co")).toEqual({
      line: "git co main",
      cursor: 6,
    });
  });
});

describe("insertLiteralWord", () => {
  test("quotes the text as one word and leaves a gap after it", () => {
    expect(insertLiteralWord(atEnd("git commit -m "), "fix the build")).toEqual(
      atEnd("git commit -m 'fix the build' "),
    );
  });

  test("a single quote inside survives", () => {
    expect(insertLiteralWord(atEnd("echo "), "it's").line).toBe("echo 'it'\\''s' ");
  });

  test("a plain word goes in bare", () => {
    expect(insertLiteralWord(atEnd("grep "), "TODO").line).toBe("grep TODO ");
  });

  test("an empty text becomes an empty argument", () => {
    expect(insertLiteralWord(atEnd("echo "), "").line).toBe("echo '' ");
  });

  test("replaces the word being built", () => {
    expect(insertLiteralWord(atEnd("grep fo"), "foo bar").line).toBe("grep 'foo bar' ");
  });

  test("goes in at the insertion point", () => {
    expect(insertLiteralWord({ line: "grep  src", cursor: 5 }, "a b")).toEqual({
      line: "grep 'a b' src",
      cursor: 11,
    });
  });
});

describe("insertOperator", () => {
  test.each([
    ["ls -l", "|", "ls -l | "],
    ["ls -l ", "&&", "ls -l && "],
    ["make", ";", "make ; "],
    ["echo hi", ">", "echo hi > "],
    ["", "|", "| "],
  ])("%j with %j gives %j", (line, operator, expected) => {
    expect(insertOperator(atEnd(line), operator)).toEqual(atEnd(expected));
  });

  test("goes in at the insertion point", () => {
    expect(insertOperator({ line: "ls  grep x", cursor: 3 }, "|")).toEqual({
      line: "ls | grep x",
      cursor: 5,
    });
  });
});

describe("removeTokenBeforeCursor", () => {
  test.each([
    ["git checkout main ", "git checkout "],
    ["git checkout main", "git checkout"],
    ["ls | ", "ls "],
    ["ls", ""],
    ["", ""],
  ])("%j becomes %j", (line, expected) => {
    expect(removeTokenBeforeCursor(atEnd(line))).toEqual(atEnd(expected));
  });

  test("removes the token before an insertion point inside the line", () => {
    expect(removeTokenBeforeCursor({ line: "a b c", cursor: 3 })).toEqual({
      line: "a c",
      cursor: 2,
    });
  });
});

describe("replaceTokenKeepingCursor", () => {
  test("a swap keeps the insertion point at the end", () => {
    const line = "git checkout main ";
    expect(replaceTokenKeepingCursor(atEnd(line), tokenAt(line, 1), "switch")).toEqual(
      atEnd("git switch main "),
    );
  });

  test("a swap before the insertion point moves it by the change in length", () => {
    const line = "git checkout main";
    expect(replaceTokenKeepingCursor({ line, cursor: 13 }, tokenAt(line, 1), "sw")).toEqual({
      line: "git sw main",
      cursor: 7,
    });
  });

  test("a swap after the insertion point leaves it alone", () => {
    const line = "git checkout main";
    expect(replaceTokenKeepingCursor({ line, cursor: 3 }, tokenAt(line, 2), "dev")).toEqual({
      line: "git checkout dev",
      cursor: 3,
    });
  });

  test("an empty text deletes the token", () => {
    const line = "git checkout main";
    expect(replaceTokenKeepingCursor(atEnd(line), tokenAt(line, 1), "")).toEqual(atEnd("git main"));
  });
});

describe("withGapAtCursor", () => {
  test.each([
    ["git status", "git status "],
    ["git status ", "git status "],
    ["", ""],
    ["ls |", "ls | "],
  ])("%j becomes %j", (line, expected) => {
    expect(withGapAtCursor(atEnd(line))).toEqual(atEnd(expected));
  });

  test("steps over a space that is already there", () => {
    expect(withGapAtCursor({ line: "git checkout main", cursor: 3 })).toEqual({
      line: "git checkout main",
      cursor: 4,
    });
  });

  test("opens a gap between two joined tokens", () => {
    expect(withGapAtCursor({ line: "ls|wc", cursor: 2 })).toEqual({ line: "ls |wc", cursor: 3 });
  });
});

describe("withoutTrailingGap", () => {
  test.each([
    ["git checkout main ", "git checkout main"],
    ["ls  \t", "ls"],
    ["touch a\\ ", "touch a\\ "],
    ["touch a\\  ", "touch a\\ "],
    ["", ""],
  ])("%j runs as %j", (line, ran) => {
    expect(withoutTrailingGap(line)).toBe(ran);
  });
});

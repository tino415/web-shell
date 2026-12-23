import { describe, expect, test } from "vitest";
import { fishCandidates, fishLine, parseFishCompletions, quoteForFish } from "./fish";

describe("quoteForFish", () => {
  test.each([
    ["plain", "'plain'"],
    ["", "''"],
    ["it's", "'it\\'s'"],
    ["back\\slash", "'back\\\\slash'"],
    ["\\'", "'\\\\\\''"],
    ["(rm -rf ~) $HOME *.txt {a,b} ; & | > \n", "'(rm -rf ~) $HOME *.txt {a,b} ; & | > \n'"],
  ])("%j becomes %j", (text, quoted) => {
    expect(quoteForFish(text)).toBe(quoted);
  });
});

describe("fishLine", () => {
  test("every word is quoted, the word under the cursor too", () => {
    expect(fishLine(["git", "remote"], "a")).toBe("'git' 'remote' 'a'");
    expect(fishLine(["tar"], "-")).toBe("'tar' '-'");
  });

  test("an empty word under the cursor leaves a space at the end", () => {
    expect(fishLine(["git"], "")).toBe("'git' ");
  });
});

describe("parseFishCompletions", () => {
  test("a value, then a tab and its description", () => {
    expect(parseFishCompletions("status\tShow the status\nfile.txt\n\n-x\t \n")).toEqual([
      { value: "status", description: "Show the status" },
      { value: "file.txt" },
      { value: "-x" },
    ]);
  });
});

describe("fishCandidates", () => {
  const completions = [
    { value: "-v", description: "Verbose" },
    { value: "--file=" },
    { value: "serve", description: "Serve" },
    { value: "notes.txt" },
    { value: "other", description: "Matched by fish, not by the prefix" },
  ];

  test("flags, and words fish describes, that start with the word typed", () => {
    expect(fishCandidates(completions, "", 1)).toEqual([
      {
        insertText: "-v",
        label: "-v",
        description: "Verbose",
        kind: "flag",
        source: "fish",
        appendSpace: true,
      },
      { insertText: "--file=", label: "--file=", kind: "flag", source: "fish", appendSpace: false },
      {
        insertText: "serve",
        label: "serve",
        description: "Serve",
        kind: "subcommand",
        source: "fish",
        appendSpace: true,
      },
      {
        insertText: "other",
        label: "other",
        description: "Matched by fish, not by the prefix",
        kind: "subcommand",
        source: "fish",
        appendSpace: true,
      },
    ]);
    expect(fishCandidates(completions, "s", 2).map(({ label, kind }) => [label, kind])).toEqual([
      ["serve", "value"],
    ]);
  });
});

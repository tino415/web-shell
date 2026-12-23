import { describe, expect, test } from "vitest";
import { completionContext } from "../../shared/shell";
import { bashWordKind, bashWords, lineForBashCompletion } from "./bashCompletion";
import { noBashAnswer } from "./fakeTarget";

describe("bashWords", () => {
  test("a trailing space under nospace is the source asking for a space", () => {
    expect(
      bashWords({ ...noBashAnswer, nospace: true, words: ["checkout ", "--format=", "dir/"] }),
    ).toEqual([
      { text: "checkout", appendSpace: true },
      { text: "--format=", appendSpace: false },
      { text: "dir/", appendSpace: false },
    ]);
  });

  test("without nospace only = and / hold the space back", () => {
    expect(bashWords({ ...noBashAnswer, words: ["a ", "b", "c=", "d/"] })).toEqual([
      { text: "a ", appendSpace: true },
      { text: "b", appendSpace: true },
      { text: "c=", appendSpace: false },
      { text: "d/", appendSpace: false },
    ]);
  });
});

describe("bashWordKind", () => {
  test.each([
    ["-v", 1, "flag"],
    ["--verbose", 3, "flag"],
    ["checkout", 1, "subcommand"],
    ["main", 2, "value"],
  ] as const)("%j at word %d is a %s", (text, wordIndex, kind) => {
    expect(bashWordKind(text, wordIndex)).toBe(kind);
  });
});

describe("lineForBashCompletion", () => {
  const lineFor = (line: string) => {
    const context = completionContext(line, line.length);
    return lineForBashCompletion(context.commandLine, context.word, context.commandStart);
  };

  test("a plain or single-quoted word is sent as typed", () => {
    expect(lineFor("ls | cat su")).toBe("cat su");
    expect(lineFor("cat 'my f")).toBe("cat 'my f");
  });

  test("a double-quoted or escaped word is sent in an open single quote", () => {
    expect(lineFor('ls | cat "my f')).toBe("cat 'my f");
    expect(lineFor("cat my\\ f")).toBe("cat 'my f");
    expect(lineFor("cat \"it's")).toBe("cat 'it'\\''s");
  });

  test("a word with an expansion is sent as typed", () => {
    expect(lineFor('cat "$HOME/x')).toBe('cat "$HOME/x');
  });
});

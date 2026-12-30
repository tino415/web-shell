import { describe, expect, it } from "vitest";
import { lineWithWords, takesWords } from "./line-with-words";

describe("lineWithWords", () => {
  it.each([
    ["a space", "my notes", "rm -- 'my notes'"],
    ["a quote", "it's", String.raw`rm -- 'it'\''s'`],
    ["a new line", "a\nb", String.raw`rm -- $'a\nb'`],
    ["a command", "$(x)", "rm -- '$(x)'"],
    ["an operator", ";", "rm -- ';'"],
    ["a leading dash", "-rf", "rm -- -rf"],
    ["nothing", "", "rm -- ''"],
  ])("keeps a word with %s one word", (_what, word, line) => {
    expect(lineWithWords("rm --", [word])).toBe(line);
  });

  it("puts one space between the words, and none behind a line that ends in one", () => {
    expect(lineWithWords("cp ", ["a b", "c"])).toBe("cp 'a b' c");
  });

  it("leaves a line without words as it is", () => {
    expect(lineWithWords("ls; pwd ", [])).toBe("ls; pwd ");
  });
});

describe("takesWords", () => {
  it.each([
    "ls",
    "grep -rnI --",
    "cd /tmp && ls",
    "ls | grep",
    "FOO=1 make",
    "echo > out",
    "ls 'a b'",
  ])("is true for %j", (line) => expect(takesWords(line)).toBe(true));

  it.each([
    "echo 'open",
    'echo "open',
    "ls;",
    "ls # x",
    "ls |",
    "ls &&",
    "echo >",
    "ls \\",
    "(ls -a)",
    "cat <<END",
    "cat <<END\ntext\nEND",
    "cat <<END\ntext\nEND\n",
    "",
    " ",
    "FOO=1",
  ])("is false for %j", (line) => expect(takesWords(line)).toBe(false));
});

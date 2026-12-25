import { describe, expect, test } from "vitest";
import { parseLine } from "../../../shared/shell";
import { caretIndex, chipsOf, indexOfChipBeingBuilt, KindMemory, wordPathAt } from "./chips";

const rolesOf = (line: string, memory = new KindMemory()) =>
  chipsOf(parseLine(line), memory).map((chip) => [chip.token.text, chip.role]);

describe("chipsOf", () => {
  test("the first word is the command and dashes make flags", () => {
    expect(rolesOf("ls -la src")).toEqual([
      ["ls", "command"],
      ["-la", "flag"],
      ["src", "argument"],
    ]);
  });

  test("operators and redirects are told apart from words", () => {
    expect(rolesOf("cat a | grep x > out.txt")).toEqual([
      ["cat", "command"],
      ["a", "argument"],
      ["|", "operator"],
      ["grep", "command"],
      ["x", "argument"],
      [">", "redirect"],
      ["out.txt", "file"],
    ]);
  });

  test("a word quoted with a dollar sign is no variable", () => {
    expect(rolesOf(`cat $'two\\nlines' $"text"`)).toEqual([
      ["cat", "command"],
      ["$'two\\nlines'", "argument"],
      ['$"text"', "argument"],
    ]);
  });

  test("a remembered kind colours the word at the same place in the command", () => {
    const memory = new KindMemory();
    memory.remember(["git", "checkout"], "subcommand");
    memory.remember(["git", "checkout", "main"], "value");
    expect(rolesOf("git checkout main", memory)).toEqual([
      ["git", "command"],
      ["checkout", "subcommand"],
      ["main", "value"],
    ]);
  });

  test("the memory follows the words, not the offsets", () => {
    const memory = new KindMemory();
    memory.remember(["git", "checkout"], "subcommand");
    expect(rolesOf("cd x && git checkout", memory).at(-1)).toEqual(["checkout", "subcommand"]);
    expect(rolesOf("docker checkout", memory).at(-1)).toEqual(["checkout", "argument"]);
  });

  test("variables, assignments, directories and lone dashes", () => {
    expect(rolesOf("FOO=1 echo $HOME src/ - --")).toEqual([
      ["FOO=1", "assignment"],
      ["echo", "command"],
      ["$HOME", "variable"],
      ["src/", "directory"],
      ["-", "argument"],
      ["--", "argument"],
    ]);
  });
});

describe("wordPathAt", () => {
  test("gives the words of the command up to the one starting there", () => {
    const parsed = parseLine("ls | git checkout main");
    expect(wordPathAt(parsed, 9)).toEqual(["git", "checkout"]);
    expect(wordPathAt(parsed, 3)).toBeNull();
  });

  test("unquotes the words", () => {
    expect(wordPathAt(parseLine("git commit -m 'a b'"), 14)).toEqual([
      "git",
      "commit",
      "-m",
      "a b",
    ]);
  });
});

describe("caret", () => {
  const chips = chipsOf(parseLine("git checkout ma"), new KindMemory());

  test("sits after the chips that end before it", () => {
    expect(caretIndex(chips, 15)).toBe(3);
    expect(caretIndex(chips, 13)).toBe(2);
    expect(caretIndex(chips, 0)).toBe(0);
  });

  test("the word it touches is the one being built", () => {
    expect(indexOfChipBeingBuilt(chips, 15)).toBe(2);
    expect(indexOfChipBeingBuilt(chips, 13)).toBe(-1);
  });

  test("an operator is never being built", () => {
    expect(indexOfChipBeingBuilt(chipsOf(parseLine("ls |"), new KindMemory()), 4)).toBe(-1);
  });
});

import { describe, expect, it } from "vitest";
import { completionWords, unquote } from "./completionWords";

describe("completionWords", () => {
  it("splits a simple command and finds the word under the cursor", () => {
    const words = completionWords("git checkout ma", 15);
    expect(words).toMatchObject({
      words: ["git", "checkout", "ma"],
      cword: 2,
      commandName: "git",
      currentWord: "ma",
      previousWord: "checkout",
      wordToMatch: "ma",
      replacedPrefix: "",
      before: "git checkout ma",
      after: "",
      inCommandPosition: false,
    });
  });

  it("adds an empty word after trailing whitespace", () => {
    expect(completionWords("git ", 4)).toMatchObject({
      words: ["git", ""],
      cword: 1,
      currentWord: "",
      previousWord: "git",
    });
  });

  it("adds an empty word for a cursor between two words", () => {
    expect(completionWords("git  status", 4)).toMatchObject({
      words: ["git", "", "status"],
      cword: 1,
      after: " status",
    });
  });

  it("completes up to the cursor inside a word but keeps the whole word", () => {
    expect(completionWords("git checkout", 7)).toMatchObject({
      words: ["git", "checkout"],
      currentWord: "che",
      after: "ckout",
    });
  });

  it("keeps quoted whitespace inside one word and unquotes the part to match", () => {
    expect(completionWords(`cat "my fi`, 10)).toMatchObject({
      words: ["cat", `"my fi`],
      currentWord: `"my fi`,
      wordToMatch: "my fi",
    });
    expect(completionWords(`cat 'a b'\\ c d`, 14)).toMatchObject({
      words: ["cat", `'a b'\\ c`, "d"],
      cword: 2,
    });
  });

  it("splits at COMP_WORDBREAKS and remembers the unquoted prefix of the shell word", () => {
    expect(completionWords("ssh -o Compression=y", 20)).toMatchObject({
      words: ["ssh", "-o", "Compression", "=", "y"],
      cword: 4,
      currentWord: "y",
      previousWord: "=",
      replacedPrefix: "Compression=",
    });
    expect(completionWords("scp 'my host':/tm", 17)).toMatchObject({
      words: ["scp", "'my host'", ":", "/tm"],
      replacedPrefix: "my host:",
      wordToMatch: "/tm",
    });
  });

  it("puts a cursor right after a wordbreak on the break with an empty readline word", () => {
    expect(completionWords("cmd --opt=", 10)).toMatchObject({
      words: ["cmd", "--opt", "="],
      cword: 2,
      currentWord: "",
      replacedPrefix: "--opt=",
    });
  });

  it("groups consecutive wordbreak characters", () => {
    expect(completionWords("cmd a:=b", 8).words).toEqual(["cmd", "a", ":=", "b"]);
  });

  it("knows when the cursor is on the command itself", () => {
    expect(completionWords("gi", 2).inCommandPosition).toBe(true);
    expect(completionWords("", 0)).toMatchObject({
      words: [""],
      cword: 0,
      inCommandPosition: true,
    });
    expect(completionWords("git", 3).inCommandPosition).toBe(true);
    expect(completionWords("git x", 1).inCommandPosition).toBe(true);
  });

  it("unquotes the command name", () => {
    expect(completionWords(`"/usr/bin/git" sta`, 18).commandName).toBe("/usr/bin/git");
  });

  it("clamps a cursor outside the line", () => {
    expect(completionWords("ls", 99).before).toBe("ls");
    expect(completionWords("ls", -3).before).toBe("");
  });
});

describe("unquote", () => {
  it.each([
    ["plain", "plain"],
    ["a\\ b", "a b"],
    ["'single $x \\n'", "single $x \\n"],
    [`"double \\$x \\" \\\\ \\n"`, `double $x " \\ \\n`],
    ["$'tab\\there\\x41\\101\\u00e9\\'q'", "tab\there\x41Aé'q"],
    [`"unclosed`, "unclosed"],
    ["'unclosed", "unclosed"],
    ["trailing\\", "trailing"],
    ["mixed'a b'\"c d\"e", "mixeda bc de"],
    ["line\\\ncontinued", "linecontinued"],
  ])("unquotes %j", (raw, value) => {
    expect(unquote(raw)).toBe(value);
  });
});

import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { quoteShellWord, shellCommand } from "./shellQuote";

const awkwardWords = [
  "",
  "plain",
  "two words",
  "it's",
  "'",
  "''",
  `"double"`,
  "$HOME",
  "$(touch /nonexistent/pwned)",
  "`id`",
  "a;b|c&d",
  "line\nbreak",
  "tab\there",
  "back\\slash",
  "!event",
  "~",
  "~/dir",
  "*",
  "[a]?",
  "#comment",
  "NAME=value",
  "-n",
  "{a,b}",
  "ünïcödé ✓",
  "%s",
];

function wordsAfterParsing(shell: string, command: string): string[] {
  const output = execFileSync(shell, ["-c", `printf '%s\\0' ${command}`], { encoding: "utf8" });
  return output.split("\0").slice(0, -1);
}

describe("shellCommand", () => {
  for (const shell of ["sh", "bash"]) {
    it(`gives ${shell} back every word as it was`, () => {
      expect(wordsAfterParsing(shell, shellCommand(awkwardWords))).toEqual(awkwardWords);
    });
  }

  it("leaves a plain word as it is", () => {
    expect(shellCommand(["/usr/bin/bash", "--norc", "a.b,c:d@e%f+g"])).toBe(
      "/usr/bin/bash --norc a.b,c:d@e%f+g",
    );
  });
});

describe("quoteShellWord", () => {
  it("quotes a word that would become an assignment or a home directory", () => {
    expect(quoteShellWord("NAME=value")).toBe("'NAME=value'");
    expect(quoteShellWord("~")).toBe("'~'");
  });

  it("closes and reopens the quotes around a single quote", () => {
    expect(quoteShellWord("it's")).toBe(`'it'\\''s'`);
  });
});

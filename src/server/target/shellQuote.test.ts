import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  commandForEveryLoginShell,
  commandThroughShForEveryLoginShell,
  quoteShellWord,
  shellCommand,
} from "./shellQuote";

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

const blockWords = [
  ...awkwardWords,
  "grep 'a\\\\b' file",
  "awk '!seen[$0]++' file",
  "first\nsecond",
  "trailing newline\n",
  "\n\n",
  "%d %s %%",
  "\\101\\n",
  "-",
  "--",
  "ascii\u0001control\u007f",
];

function wordsAfterParsing(shell: string, command: string): string[] {
  const output = execFileSync(shell, ["-c", `printf '%s\\0' ${command}`], { encoding: "utf8" });
  return output.split("\0").slice(0, -1);
}

describe("shellCommand", () => {
  for (const shell of ["sh", "bash"]) {
    it(`gives ${shell} back every word as it was`, () => {
      expect(wordsAfterParsing(shell, shellCommand(blockWords))).toEqual(blockWords);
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

describe("commandForEveryLoginShell", () => {
  const wordsEveryShellReads = awkwardWords.filter((word) => !/['\\\n!]/.test(word));
  const shells = ["sh", "dash", "bash", "fish", "csh", "tcsh", "zsh"].filter(isInstalled);

  for (const shell of shells) {
    it(`gives ${shell} back every word as it was`, () => {
      const command = commandForEveryLoginShell(["printf", "%s@@", ...wordsEveryShellReads]);
      const output = execFileSync(shell, ["-c", command], { encoding: "utf8" });
      expect(output.split("@@").slice(0, -1)).toEqual(wordsEveryShellReads);
    });
  }

  it("is tried at least under sh and fish", () => {
    expect(shells).toEqual(expect.arrayContaining(["sh", "fish"]));
  });

  it("quotes every word but a plain one", () => {
    expect(commandForEveryLoginShell(["sh", "-c", "exec bash", "$1", "a.b/c_d-e"])).toBe(
      "sh -c 'exec bash' '$1' a.b/c_d-e",
    );
  });

  it.each(["it's", "back\\slash", "line\nbreak", "!event"])(
    "refuses %j, which some login shell would read otherwise",
    (word) => {
      expect(() => commandForEveryLoginShell([word])).toThrow(
        "cannot be quoted for every login shell",
      );
    },
  );
});

describe("commandThroughShForEveryLoginShell", () => {
  const shells = ["sh", "dash", "bash", "fish", "csh", "tcsh", "zsh"].filter(isInstalled);

  for (const shell of shells) {
    it(`runs every word as it was when ${shell} is the login shell`, () => {
      const command = commandThroughShForEveryLoginShell(["printf", "%s@@", ...blockWords]);
      const output = execFileSync(shell, ["-c", command], { encoding: "utf8" });
      expect(output.split("@@").slice(0, -1)).toEqual(blockWords);
    });
  }

  it("is tried at least under sh and fish", () => {
    expect(shells).toEqual(expect.arrayContaining(["sh", "fish"]));
  });

  const otherShellsConfig = "/test-ssh/config-other-shells";
  const itOnTestMachine = existsSync(otherShellsConfig) ? it : it.skip;

  itOnTestMachine.each(["remote-fish", "remote-csh"])(
    "runs every word as it was when sshd hands it to the login shell of %s",
    (alias) => {
      const command = commandThroughShForEveryLoginShell(["printf", "%s@@", ...blockWords]);
      const output = execFileSync(
        "ssh",
        ["-F", otherShellsConfig, "-o", "BatchMode=yes", alias, command],
        { encoding: "utf8" },
      );
      expect(output.split("@@").slice(0, -1)).toEqual(blockWords);
    },
  );

  it("leaves a plain line readable", () => {
    expect(commandThroughShForEveryLoginShell(["/usr/bin/bash", "echo hi"])).toMatch(
      / '\/usr\/bin\/bash' 'echo hi'$/,
    );
  });
});

function isInstalled(shell: string): boolean {
  try {
    execFileSync("sh", ["-c", `command -v ${shell}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

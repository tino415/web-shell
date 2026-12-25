import { describe, expect, it } from "vitest";
import { unquoteWord } from "../../../shared/shell";
import { spellFromHome, spellFromSession } from "./spelled-path";

const home = "/home/dev";
const directory = "/home/dev/src/web-shell";

const spellings = [
  ["/home/dev/src/web-shell", "."],
  ["/home/dev/src/web-shell/README.md", "README.md"],
  ["/home/dev/src/web-shell/src/web/theme.css", "src/web/theme.css"],
  ["/home/dev/src/web-shell/-dash", "./-dash"],
  ["/home/dev/src/web-shell/~odd", "'./~odd'"],
  ["/home/dev/meeting notes.txt", "~/'meeting notes.txt'"],
  ["/home/dev", "~"],
  ["/home/developer/x", "/home/developer/x"],
  ["/etc/hosts", "/etc/hosts"],
  ["/tmp/it's", "'/tmp/it'\\''s'"],
] as const;

describe("spellFromSession", () => {
  it.each(spellings)("spells %s as %s", (path, spelled) => {
    expect(spellFromSession(path, { directory, home })).toBe(spelled);
  });

  it.each(spellings)("%s comes back from its spelling", (path, spelled) => {
    expect(resolved(unquoteWord(spelled))).toBe(path);
  });

  it("is relative to a session at the root", () => {
    expect(spellFromSession("/etc/hosts", { directory: "/", home })).toBe("etc/hosts");
  });
});

describe("spellFromHome", () => {
  it("starts with ~ under home", () => {
    expect(spellFromHome("/home/dev/src/web-shell/src", home)).toBe("~/src/web-shell/src");
  });

  it.each([undefined, "/"])("is absolute when home is %s", (unusable) => {
    expect(spellFromHome("/a b", unusable)).toBe("'/a b'");
  });
});

function resolved(word: string): string {
  if (word === ".") return directory;
  if (word === "~") return home;
  if (word.startsWith("~/")) return home + word.slice(1);
  if (word.startsWith("/")) return word;
  return `${directory}/${word.replace(/^\.\//, "")}`;
}

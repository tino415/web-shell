import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../../../shared/files";
import {
  copyLine,
  deleteLine,
  deleteSeveralLine,
  moveLine,
  newFolderLine,
  renameLine,
} from "./change-lines";

describe("the lines Files runs", () => {
  it("make a folder by its whole path", () => {
    expect(newFolderLine("/home/dev/notes")).toBe("mkdir -- /home/dev/notes");
    expect(newFolderLine("/home/dev/old notes")).toBe("mkdir -- '/home/dev/old notes'");
  });

  it("rename an entry by both whole paths, and overwrite nothing", () => {
    expect(renameLine("/home/dev/a.txt", "/home/dev/it's b.txt")).toBe(
      "mv -nT -- /home/dev/a.txt '/home/dev/it'\\''s b.txt'",
    );
  });

  it.each([
    ["a folder with all that is in it", { kind: "directory", isLink: false }, "-rf"],
    ["a link to a folder, and not what is in there", { kind: "directory", isLink: true }, "-f"],
    ["a file", { kind: "file", isLink: false }, "-f"],
    ["a link to a file", { kind: "file", isLink: true }, "-f"],
    ["a pipe", { kind: "other", isLink: false }, "-f"],
  ] as const)("delete %s by its whole path", (_, kind, flag) => {
    const entry: BrowsedEntry = { name: "old one", size: null, modifiedAt: null, ...kind };
    expect(deleteLine("/home/dev/old one", entry)).toBe(`rm ${flag} -- '/home/dev/old one'`);
  });
});

describe("the lines Files runs for several entries", () => {
  const filesAndLinks = ["/home/dev/a.txt", "/home/dev/b c.txt"];
  const all = [...filesAndLinks, "/home/dev/build"];

  it("move them all into a folder, and overwrite nothing", () => {
    expect(moveLine(all, "/home/dev/docs")).toBe(
      "mv -n -t /home/dev/docs -- /home/dev/a.txt '/home/dev/b c.txt' /home/dev/build",
    );
  });

  it("copy them all into a folder, and overwrite nothing", () => {
    expect(copyLine(all, "/home/dev/docs")).toBe(
      "cp -a -n -t /home/dev/docs -- /home/dev/a.txt '/home/dev/b c.txt' /home/dev/build",
    );
  });

  it("delete only the folders with what is in them", () => {
    expect(deleteSeveralLine(filesAndLinks, ["/home/dev/build"])).toBe(
      "rm -f -- /home/dev/a.txt '/home/dev/b c.txt'; rm -rf -- /home/dev/build",
    );
    expect(deleteSeveralLine(filesAndLinks, [])).toBe(
      "rm -f -- /home/dev/a.txt '/home/dev/b c.txt'",
    );
    expect(deleteSeveralLine([], ["/home/dev/build"])).toBe("rm -rf -- /home/dev/build");
  });

  const hostileNames = ["-rf", "it's", 'say "hi"', "$(touch pwned)", "*", "two\nlines"];
  const hostilePaths = hostileNames.map((name) => `/home/dev/${name}`);
  const quoted =
    "/home/dev/-rf '/home/dev/it'\\''s' '/home/dev/say \"hi\"' '/home/dev/$(touch pwned)' " +
    "'/home/dev/*' $'/home/dev/two\\nlines'";

  it("hold each name as one word, whatever is in it", () => {
    expect(moveLine(hostilePaths, "/home/dev/old docs")).toBe(
      `mv -n -t '/home/dev/old docs' -- ${quoted}`,
    );
    expect(copyLine(hostilePaths, "/home/dev/old docs")).toBe(
      `cp -a -n -t '/home/dev/old docs' -- ${quoted}`,
    );
    expect(deleteSeveralLine(hostilePaths, hostilePaths)).toBe(
      `rm -f -- ${quoted}; rm -rf -- ${quoted}`,
    );
  });
});

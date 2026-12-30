import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../../../shared/files";
import { deleteLine, newFolderLine, renameLine } from "./change-lines";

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

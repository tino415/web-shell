import { describe, expect, it } from "vitest";
import { newFolderLine, renameLine } from "./change-lines";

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
});

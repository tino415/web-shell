import { describe, expect, it } from "vitest";
import { newFolderLine } from "./change-lines";

describe("the lines Files runs", () => {
  it("make a folder by its whole path", () => {
    expect(newFolderLine("/home/dev/notes")).toBe("mkdir -- /home/dev/notes");
    expect(newFolderLine("/home/dev/old notes")).toBe("mkdir -- '/home/dev/old notes'");
  });
});

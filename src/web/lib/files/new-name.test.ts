import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../../../shared/files";
import { checkName, nameInAField, openWithUnsavedText, type FolderToNameIn } from "./new-name";

function entry(name: string): BrowsedEntry {
  return { name, kind: "file", isLink: false, size: 5, modifiedAt: null };
}

const folder: FolderToNameIn = {
  entries: [entry("todo.txt"), entry(".env")],
  showsHidden: false,
};

function whyNot(typed: string, where = folder): string | undefined {
  const check = checkName(typed, where);
  if (check.usable) throw new Error(`${typed} is usable`);
  return check.why;
}

describe("a new name", () => {
  it("loses the spaces at its ends and keeps those inside", () => {
    expect(checkName("  old notes ", folder)).toEqual({ usable: true, name: "old notes" });
  });

  it("is not there yet when nothing but spaces is typed", () => {
    expect(whyNot("")).toBeUndefined();
    expect(whyNot("  ")).toBeUndefined();
  });

  it("holds no slash and is not one of the two folders every folder has", () => {
    expect(whyNot("a/b")).toBe("A name cannot hold a “/”.");
    expect(whyNot("..")).toBe("“..” cannot be a name.");
    expect(whyNot(".")).toBe("“.” cannot be a name.");
  });

  it("takes 255 bytes at most, not 255 letters", () => {
    expect(checkName("a".repeat(255), folder).usable).toBe(true);
    expect(whyNot("a".repeat(256))).toBe("This name is too long.");
    expect(whyNot("č".repeat(128))).toBe("This name is too long.");
  });

  it("is refused when it is taken", () => {
    expect(whyNot("todo.txt")).toBe("“todo.txt” is already here. Nothing is overwritten.");
    expect(whyNot(" todo.txt ")).toBe("“todo.txt” is already here. Nothing is overwritten.");
  });

  it("says that a taken name is hidden, unless hidden names show", () => {
    expect(whyNot(".env")).toBe(
      "“.env” is already here, among the hidden ones. Nothing is overwritten.",
    );
    expect(whyNot(".env", { ...folder, showsHidden: true })).toBe(
      "“.env” is already here. Nothing is overwritten.",
    );
  });

  it("differs from the old one by more than a space at its ends", () => {
    for (const typed of ["todo.txt", " todo.txt "]) {
      expect(checkName(typed, folder, "todo.txt")).toEqual({ usable: false, name: "todo.txt" });
    }
    expect(checkName(" spaced", folder, " spaced").usable).toBe(false);
    expect(checkName("Todo.txt", folder, "todo.txt").usable).toBe(true);
  });

  it("starts from the old one with a space for each line break, which is another name", () => {
    expect(nameInAField("two\nlines.txt")).toBe("two lines.txt");
    expect(checkName("two lines.txt", folder, "two\nlines.txt").usable).toBe(true);
  });

  it("is refused in words when a file there is open with unsaved text", () => {
    expect(openWithUnsavedText("todo.txt")).toBe(
      "“todo.txt” is open with unsaved text. Save or close it first.",
    );
  });
});

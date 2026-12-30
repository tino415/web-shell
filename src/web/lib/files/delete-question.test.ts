import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../../../shared/files";
import type { OpenFile } from "../text/file-commands";
import { thingToDelete, whatGoes, whatHappensInTheEditor } from "./delete-question";
import { formatModified } from "./entry-format";

const now = new Date(2026, 11, 25, 20, 10).getTime();
const changedAt = new Date(2026, 11, 25, 18, 39).getTime();
const file: BrowsedEntry = {
  name: "main.ts",
  kind: "file",
  isLink: false,
  size: 7867,
  modifiedAt: changedAt,
};
const folder: BrowsedEntry = { ...file, name: "src", kind: "directory" };

const clean = (name: string): OpenFile => ({ name, hasUnsavedText: false, isBeingSaved: false });
const unsaved = (name: string): OpenFile => ({ ...clean(name), hasUnsavedText: true });

describe("the question before a delete", () => {
  it.each([
    [file, "file"],
    [folder, "folder"],
    [{ ...folder, isLink: true }, "link"],
    [{ ...file, isLink: true }, "link"],
    [{ ...file, kind: "other" }, "file"],
  ] as const)("names what goes: %o", (entry, thing) => {
    expect(thingToDelete(entry)).toBe(thing);
  });

  it("says how large a file is and when it was changed", () => {
    expect(whatGoes(file, now)).toBe(`7.9 kB, changed ${formatModified(changedAt, now)}.`);
    expect(whatGoes({ ...file, modifiedAt: null }, now)).toBe("7.9 kB.");
    expect(whatGoes({ ...file, size: null, modifiedAt: null }, now)).toBe("");
  });

  it("says that only the link goes", () => {
    const only = "Only the link goes. What it points to stays.";
    expect(whatGoes({ ...folder, isLink: true }, now)).toBe(only);
    expect(whatGoes({ ...file, isLink: true }, now)).toBe(only);
  });

  it("says what happens to a file open in the editor", () => {
    expect(whatHappensInTheEditor(file, [])).toBe("");
    expect(whatHappensInTheEditor(file, [clean("main.ts")])).toBe(
      "It is open in the editor and closes there.",
    );
    expect(whatHappensInTheEditor(file, [unsaved("main.ts")])).toBe(
      "It is open with unsaved text. The text stays open in the editor, and Save writes the file back.",
    );
  });

  it.each([
    [[], ""],
    [["a"], "1 open file in it closes in the editor."],
    [["a", "b"], "2 open files in it close in the editor."],
  ])("counts the open files of a folder with nothing unsaved: %j", (names, words) => {
    expect(whatHappensInTheEditor(folder, names.map(clean))).toBe(words);
  });

  it.each([
    [["main.ts"], [], "“main.ts” has unsaved text and stays open in the editor."],
    [
      ["main.ts"],
      ["a"],
      "“main.ts” has unsaved text and stays open in the editor. 1 other open file closes.",
    ],
    [
      ["main.ts"],
      ["a", "b"],
      "“main.ts” has unsaved text and stays open in the editor. 2 other open files close.",
    ],
    [["a", "b"], [], "“a” and “b” have unsaved text and stay open in the editor."],
    [["a", "b", "c"], [], "“a”, “b”, and “c” have unsaved text and stay open in the editor."],
  ])("names those with unsaved text: %j beside %j", (names, others, words) => {
    const open = [...others.map(clean), ...names.map(unsaved)];
    expect(whatHappensInTheEditor(folder, open)).toBe(words);
  });
});

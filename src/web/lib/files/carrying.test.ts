import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../../../shared/files";
import { whyNotHere, type FolderToGoTo } from "./carrying";

const app = "/home/dev/app";
const carried = { folder: app, names: ["build", "notes.md", ".env"] };

function folder(path: string, names: string[] = [], showsHidden = false): FolderToGoTo {
  const entries = names.map((name): BrowsedEntry => ({
    name,
    kind: "file",
    isLink: false,
    size: 1,
    modifiedAt: null,
  }));
  return { path, entries, showsHidden };
}

describe("the folder on screen cannot take what is carried when", () => {
  it.each([
    ["it is where they are", folder(app), "They are in this folder already."],
    ["it is a carried folder", folder(`${app}/build`), "“build” cannot go into itself."],
    ["it is inside one", folder(`${app}/build/a/b`), "“build” cannot go into itself."],
    ["it is the root", folder("/"), "Entries right under / are left to the shell."],
    [
      "it could not be read",
      { path: "/srv/locked", entries: "unread", showsHidden: false },
      "What is there now could not be read.",
    ],
    [
      "it has one of the names",
      folder("/home/dev/docs", ["a.txt", "notes.md"]),
      "“notes.md” is already here. Nothing is overwritten.",
    ],
    [
      "it has one of them out of sight",
      folder("/home/dev/docs", [".env"]),
      "“.env” is already here, among the hidden ones. Nothing is overwritten.",
    ],
    [
      "it has several of them",
      folder("/home/dev/docs", ["notes.md", "build", ".env"]),
      "“build” and 2 more are already here. Nothing is overwritten.",
    ],
  ] satisfies [string, FolderToGoTo, string][])("%s", (_, where, why) => {
    expect(whyNotHere(carried, where)).toBe(why);
  });

  it("it is where the one entry is", () => {
    expect(whyNotHere({ folder: app, names: ["notes.md"] }, folder(app))).toBe(
      "It is in this folder already.",
    );
  });
});

describe("the folder on screen can take what is carried when", () => {
  it.each([
    ["no name is taken", folder("/home/dev/docs", ["a.txt"])],
    ["it only begins with the path of a carried folder", folder(`${app}/build-2`)],
    ["it is above the folder they are in", folder("/home/dev", ["app"])],
  ])("%s", (_, where) => {
    expect(whyNotHere(carried, where)).toBeUndefined();
  });
});

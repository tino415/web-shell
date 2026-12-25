import { describe, expect, it } from "vitest";
import type { BrowsedEntry, EntryKind } from "../../../shared/files";
import { byFoldersFirst, formatModified, formatSize, kindWords } from "./entry-format";

function entry(name: string, kind: EntryKind, isLink = false): BrowsedEntry {
  return { name, kind, isLink, size: null, modifiedAt: null };
}

describe("formatSize", () => {
  it.each([
    [0, "0 B"],
    [999, "999 B"],
    [1000, "1.0 kB"],
    [7867, "7.9 kB"],
    [9990, "10 kB"],
    [15000, "15 kB"],
    [182981, "183 kB"],
    [999999, "1.0 MB"],
    [5300000, "5.3 MB"],
    [2000000000, "2.0 GB"],
  ])("%d bytes are %s", (bytes, words) => {
    expect(formatSize(bytes)).toBe(words);
  });
});

describe("formatModified", () => {
  const now = new Date(2026, 11, 25, 20, 10).getTime();

  it.each([
    ["today", new Date(2026, 11, 25, 18, 39), "18:39"],
    ["this year", new Date(2026, 11, 24, 18, 39), "24 Dec"],
    ["an earlier year", new Date(2025, 7, 14, 18, 39), "14 Aug 2025"],
  ])("names a change of %s", (_when, modified, words) => {
    expect(formatModified(modified.getTime(), now, "en-GB")).toBe(words);
  });
});

describe("byFoldersFirst", () => {
  it("puts folders first and sorts each by name, digits by value", () => {
    const entries = [
      entry("b", "file"),
      entry("A", "file"),
      entry("file10", "file"),
      entry("z", "directory"),
      entry("file2", "file"),
    ];
    expect(entries.sort(byFoldersFirst).map(({ name }) => name)).toEqual([
      "z",
      "A",
      "b",
      "file2",
      "file10",
    ]);
  });
});

describe("kindWords", () => {
  it.each([
    [entry("a", "directory"), "folder"],
    [entry("a", "file"), "file"],
    [entry("a", "other"), "other"],
    [entry("a", "directory", true), "link to a folder"],
    [entry("a", "file", true), "link to a file"],
    [entry("a", "other", true), "link"],
  ])("%o reads as %s", (described, words) => {
    expect(kindWords(described)).toBe(words);
  });
});

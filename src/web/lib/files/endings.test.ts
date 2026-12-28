import { describe, expect, it } from "vitest";
import type { BrowsedEntry, EntryKind } from "../../../shared/files";
import { endingOf, endingsOf, mostFrequent } from "./endings";

function entry(name: string, kind: EntryKind = "file"): BrowsedEntry {
  return { name, kind, isLink: false, size: null, modifiedAt: null };
}

describe("endingOf", () => {
  it.each([
    ["a.xml", ".xml"],
    ["A.XML", ".xml"],
    ["a.tar.gz", ".gz"],
    ["README", undefined],
    [".bashrc", undefined],
    [".eslintrc.js", ".js"],
    ["a.", undefined],
  ])("%s ends in %s", (name, ending) => {
    expect(endingOf(name)).toBe(ending);
  });
});

describe("endingsOf", () => {
  it("counts the files, the most frequent ending first and then by name", () => {
    const entries = ["b.log", "a.xml", "c.XML", "d.csv", "README"].map((name) => entry(name));
    expect(endingsOf(entries, undefined)).toEqual([
      { ending: ".xml", count: 2 },
      { ending: ".csv", count: 1 },
      { ending: ".log", count: 1 },
    ]);
  });

  it("counts no folders", () => {
    expect(endingsOf([entry("conf.d", "directory")], undefined)).toEqual([]);
  });

  it("keeps a picked ending no file has", () => {
    expect(endingsOf([entry("a.log")], ".xml")).toEqual([
      { ending: ".log", count: 1 },
      { ending: ".xml", count: 0 },
    ]);
  });
});

describe("mostFrequent", () => {
  const rotated = Array.from({ length: 40 }, (_, day) => entry(`access.${day + 100}`));

  it("offers twelve endings of a folder where every file has its own", () => {
    const endings = endingsOf([...rotated, entry("a.xml"), entry("b.xml")], undefined);
    const offered = mostFrequent(endings, undefined);
    expect(offered).toHaveLength(12);
    expect(offered[0]).toEqual({ ending: ".xml", count: 2 });
  });

  it("offers a picked ending that is not among them", () => {
    const offered = mostFrequent(endingsOf(rotated, ".139"), ".139");
    expect(offered).toHaveLength(13);
    expect(offered.at(-1)).toEqual({ ending: ".139", count: 1 });
  });
});

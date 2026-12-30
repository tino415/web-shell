import { describe, expect, it } from "vitest";
import { AgentProtocolError } from "../agent/wire";
import { parseDirectoryReading, parseFolderMeasuring } from "./directory-reading";

function reply(...fields: string[]): Buffer {
  return Buffer.from(fields.map((field) => `${field}\0`).join(""), "utf8");
}

describe("parseDirectoryReading", () => {
  it("gives each entry its kind, and its size and time where stat had them", () => {
    const payload = reply(
      ...["listed", "3", "d", "sub", "ol", "broken", "fl", "link", ""],
      ...["./sub", "4096", "1700000000", "./link", "5", "1700000001"],
    );
    expect(parseDirectoryReading(payload)).toEqual({
      opened: true,
      truncated: false,
      entries: [
        { name: "sub", kind: "directory", isLink: false, size: 4096, modifiedAt: 1700000000000 },
        { name: "broken", kind: "other", isLink: true, size: null, modifiedAt: null },
        { name: "link", kind: "file", isLink: true, size: 5, modifiedAt: 1700000001000 },
      ],
    });
  });

  it("keeps the sizes of two entries whose names decode to the same text", () => {
    const payload = reply(
      ...["listed", "2", "f", "bad-�", "f", "bad-�", ""],
      ...["./bad-�", "1", "10", "./bad-�", "2", "20"],
    );
    expect(parseDirectoryReading(payload)).toMatchObject({
      entries: [
        { size: 1, modifiedAt: 10_000 },
        { size: 2, modifiedAt: 20_000 },
      ],
    });
  });

  it("has no change time for a time no date can hold", () => {
    const payload = reply("listed", "1", "f", "a", "", "./a", "5", "99999999999999");
    expect(parseDirectoryReading(payload)).toMatchObject({
      entries: [{ name: "a", size: 5, modifiedAt: null }],
    });
  });

  it("reads an empty folder", () => {
    expect(parseDirectoryReading(reply("listed", "0", ""))).toEqual({
      opened: true,
      entries: [],
      truncated: false,
    });
  });

  it("is truncated when the folder holds more than it lists", () => {
    expect(parseDirectoryReading(reply("listed", "2", "f", "a", ""))).toMatchObject({
      truncated: true,
    });
  });

  it.each([
    ["missing", "missing"],
    ["not-a-directory", "notADirectory"],
    ["denied", "denied"],
  ])("reads %s as a folder that did not open", (answer, reason) => {
    expect(parseDirectoryReading(reply(answer))).toEqual({ opened: false, reason });
  });

  it.each([
    ["an unknown first field", reply("moved")],
    ["an empty reply", Buffer.alloc(0)],
    ["names that never end", reply("listed", "1", "f", "a")],
  ])("refuses %s", (_what, payload) => {
    expect(() => parseDirectoryReading(payload)).toThrow(AgentProtocolError);
  });
});

describe("parseFolderMeasuring", () => {
  it.each([
    ["1", true],
    ["0", false],
  ])("reads the counts of a folder, whole being %s", (whole, isWhole) => {
    expect(parseFolderMeasuring(reply("measured", "1204", "88", "48000000", whole))).toEqual({
      measured: true,
      files: 1204,
      folders: 88,
      bytes: 48_000_000,
      whole: isWhole,
    });
  });

  it.each([
    ["missing", "missing"],
    ["not-a-directory", "notADirectory"],
    ["denied", "denied"],
  ])("reads %s as a folder that did not open", (answer, reason) => {
    expect(parseFolderMeasuring(reply(answer))).toEqual({ measured: false, reason });
  });

  it.each([
    ["an unknown first field", reply("listed", "1", "2", "3", "1")],
    ["an empty reply", Buffer.alloc(0)],
    ["counts cut short", reply("measured", "1", "2")],
  ])("refuses %s", (_what, payload) => {
    expect(() => parseFolderMeasuring(payload)).toThrow(AgentProtocolError);
  });
});

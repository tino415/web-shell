import { describe, expect, it } from "vitest";
import { AgentProtocolError } from "../agent/wire";
import { parseFileReading } from "./file-reading";

const limit = 8;

function readReply(...bytes: number[]): Buffer {
  return Buffer.concat([Buffer.from("read\0"), Buffer.from(bytes)]);
}

describe("parseFileReading", () => {
  it("gives the text of a file", () => {
    expect(parseFileReading(Buffer.from("read\0one\ntwo"), limit)).toEqual({
      read: true,
      text: "one\ntwo",
      truncated: false,
    });
  });

  it("cuts at the limit and says so", () => {
    expect(parseFileReading(readReply(...Buffer.from("123456789")), limit)).toEqual({
      read: true,
      text: "12345678",
      truncated: true,
    });
  });

  it("drops a character cut at the limit and marks one cut in the file itself", () => {
    const halfOfAnE = 0xc3;
    const seven = [...Buffer.from("1234567")];
    expect(parseFileReading(readReply(...seven, halfOfAnE, 0xa9), limit)).toMatchObject({
      text: "1234567",
    });
    expect(parseFileReading(readReply(...seven, halfOfAnE), limit)).toMatchObject({
      text: "1234567\ufffd",
    });
  });

  it("takes a zero byte for a sign that the file is not text", () => {
    expect(parseFileReading(readReply(0x61, 0, 0x62), limit)).toEqual({
      read: false,
      reason: "notText",
    });
  });

  it.each([
    ["missing", "missing"],
    ["not-a-file", "notAFile"],
    ["denied", "denied"],
  ])("reads %s as a file that was not read", (answer, reason) => {
    expect(parseFileReading(Buffer.from(`${answer}\0`), limit)).toEqual({ read: false, reason });
  });

  it.each([
    ["an unknown first field", Buffer.from("moved\0")],
    ["an empty reply", Buffer.alloc(0)],
  ])("refuses %s", (_what, payload) => {
    expect(() => parseFileReading(payload, limit)).toThrow(AgentProtocolError);
  });
});

import { describe, expect, it } from "vitest";
import { AgentProtocolError } from "../agent/wire";
import {
  agentTimeOf,
  parseDirectoryMaking,
  parseFileStat,
  parseTextReading,
  parseTextWriting,
} from "./text-file-answers";

function payload(...fields: (string | Buffer)[]): Buffer {
  return Buffer.concat(fields.flatMap((field) => [Buffer.from(field), Buffer.of(0)]));
}

function reading(text: string | Buffer): Buffer {
  return Buffer.concat([payload("read", "1700000000123456"), Buffer.from(text)]);
}

describe("the agent's answer about a file", () => {
  it("gives the time of a file in ms, which goes back as it came", () => {
    const answer = parseFileStat(payload("found", "file", "3", "1700000000123456"));
    expect(answer).toEqual({ done: true, kind: "file", size: 3, modifiedMs: 1700000000123.456 });
    expect(agentTimeOf(1700000000123.456)).toBe("1700000000123456");
  });

  it("gives the text as it is, a byte order mark and carriage returns too", () => {
    const text = "﻿one\r\ntwo";
    expect(parseTextReading(reading(text), 100)).toMatchObject({ done: true, text });
  });

  it("refuses a text over the limit", () => {
    expect(parseTextReading(reading("1234"), 3)).toEqual({ done: false, failure: "tooLarge" });
  });

  it.each([
    ["a NUL byte", Buffer.from("a\0b")],
    ["a byte that is not UTF-8", Buffer.of(0x61, 0xff)],
    ["a character cut in two", Buffer.of(0xc3)],
  ])("refuses %s", (_, bytes) => {
    expect(parseTextReading(reading(bytes), 100)).toEqual({ done: false, failure: "notText" });
  });

  it("carries a failure by its code", () => {
    expect(parseTextWriting(payload("changed"))).toEqual({ done: false, failure: "changed" });
    expect(parseDirectoryMaking(payload("denied"))).toEqual({ done: false, failure: "denied" });
  });

  it.each([
    ["an unknown word", () => parseTextWriting(payload("toString"))],
    ["an unknown kind", () => parseFileStat(payload("found", "door", "3", "1"))],
    ["a size that is no number", () => parseFileStat(payload("found", "file", "3x", "1"))],
    ["the word of another request", () => parseDirectoryMaking(payload("written"))],
  ])("throws on %s", (_, parse) => {
    expect(parse).toThrow(AgentProtocolError);
  });
});

import { describe, expect, it } from "vitest";
import { keptOutputLength } from "../../../shared/output-limit";
import { nothingReceived, receiveChunk, type ReceivedOutput } from "./received-output";

function receiveAll(chunks: [number, string][]): ReceivedOutput {
  return chunks.reduce(
    (output, [offset, data]) => receiveChunk(output, { offset, data }).output,
    nothingReceived,
  );
}

describe("receiveChunk", () => {
  it("appends chunks that follow each other", () => {
    expect(
      receiveAll([
        [0, "ab"],
        [2, "cd"],
      ]),
    ).toEqual({ data: "abcd", end: 4, cut: false });
  });

  it("ignores a chunk it already has", () => {
    expect(
      receiveAll([
        [0, "ab"],
        [2, "cd"],
        [0, "ab"],
        [2, "cd"],
      ]),
    ).toEqual({
      data: "abcd",
      end: 4,
      cut: false,
    });
  });

  it("keeps only the new end of a chunk that overlaps what it has", () => {
    const received = receiveChunk({ data: "abc", end: 3, cut: false }, { offset: 2, data: "cde" });
    expect(received).toEqual({ output: { data: "abcde", end: 5, cut: false }, appended: "de" });
  });

  it("marks the output cut when the first chunk starts past the beginning", () => {
    expect(receiveAll([[100, "tail"]])).toEqual({ data: "tail", end: 104, cut: true });
  });

  it("marks the output cut and carries on when a chunk skips ahead", () => {
    expect(
      receiveAll([
        [0, "ab"],
        [10, "xy"],
        [12, "z"],
      ]),
    ).toEqual({
      data: "abxyz",
      end: 13,
      cut: true,
    });
  });
});

describe("receiveChunk beyond what it keeps", () => {
  it("keeps the server's capacity of output and no more", () => {
    expect(keptOutputLength).toBe(1024 * 1024);
  });

  it("keeps only the tail and marks the output cut", () => {
    const received = receiveChunk(
      { data: "one two ", end: 8, cut: false },
      { offset: 8, data: "three" },
      6,
    );
    expect(received).toEqual({
      output: { data: " three", end: 13, cut: true },
      appended: "three",
    });
  });

  it("moves the cut past an escape sequence it would split", () => {
    const received = receiveChunk(
      { data: "plain\x1b[1;31", end: 11, cut: false },
      { offset: 11, data: "mred\x1b[0m" },
      12,
    );
    expect(received.output.data).toBe("red\x1b[0m");
  });

  it("cuts where it lands when the escape sequence before it has ended", () => {
    const received = receiveChunk(nothingReceived, { offset: 0, data: "\x1b[1mbold text" }, 6);
    expect(received.output.data).toBe("d text");
  });
});

import { expect, test } from "vitest";
import { OutputBuffer } from "./output-buffer";

test("chunks carry the offset where they start", () => {
  const buffer = new OutputBuffer(100);
  buffer.append("abc");
  buffer.append("de");

  expect(buffer.retained()).toEqual([
    { offset: 0, data: "abc" },
    { offset: 3, data: "de" },
  ]);
  expect(buffer.length).toBe(5);
});

test("the oldest chunks are dropped whole when they fit in the excess", () => {
  const buffer = new OutputBuffer(4);
  buffer.append("ab");
  buffer.append("cd");
  buffer.append("ef");

  expect(buffer.retained()).toEqual([
    { offset: 2, data: "cd" },
    { offset: 4, data: "ef" },
  ]);
});

test("a chunk larger than the capacity keeps its tail", () => {
  const buffer = new OutputBuffer(4);
  const appended = buffer.append("0123456789");

  expect(appended).toEqual({ offset: 0, data: "0123456789" });
  expect(buffer.retained()).toEqual([{ offset: 6, data: "6789" }]);
  expect(buffer.length).toBe(10);
});

test("a cut inside an escape sequence moves past its end", () => {
  const buffer = new OutputBuffer(6);
  buffer.append("ab\x1b[31mcdef");

  expect(buffer.retained()).toEqual([{ offset: 7, data: "cdef" }]);
});

test("a cut never splits a character outside the basic plane", () => {
  const buffer = new OutputBuffer(3);
  buffer.append("ab\u{1F600}cd");

  expect(buffer.retained()).toEqual([{ offset: 4, data: "cd" }]);
});

test("a sequence split across chunks is dropped whole", () => {
  const buffer = new OutputBuffer(5);
  buffer.append("x\x1b[?10");
  buffer.append("49hyyyy");

  expect(buffer.retained()).toEqual([
    { offset: 1, data: "\x1b[?1049h" },
    { offset: 9, data: "yyyy" },
  ]);
});

test("after a cut, the replay first restores the modes in force at the cut", () => {
  const buffer = new OutputBuffer(8);
  buffer.append("\x1b[?1049h\x1b[?2004h\x1b[?25l");
  buffer.append("screen!!");

  expect(buffer.retained()).toEqual([
    { offset: 22 - 19, data: "\x1b[?1049;2004h\x1b[?25l" },
    { offset: 22, data: "screen!!" },
  ]);
});

test("modes switched after the cut are left to the retained output", () => {
  const buffer = new OutputBuffer(10);
  buffer.append("\x1b[?1h12345");
  buffer.append("\x1b[?1l");

  expect(buffer.retained()).toEqual([
    { offset: 0, data: "\x1b[?1h" },
    { offset: 5, data: "12345" },
    { offset: 10, data: "\x1b[?1l" },
  ]);
});

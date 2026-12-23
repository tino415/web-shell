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

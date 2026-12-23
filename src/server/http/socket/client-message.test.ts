import { describe, expect, test } from "vitest";
import type { ClientMessage } from "../../../shared/protocol";
import { parseClientMessage } from "./client-message";

const size = { cols: 80, rows: 24 };

const validMessages: ClientMessage[] = [
  { type: "createSession", requestId: "r", targetId: "local" },
  { type: "closeSession", requestId: "r", sessionId: "s" },
  { type: "attachSession", requestId: "r", sessionId: "s" },
  { type: "run", requestId: "r", sessionId: "s", line: "ls -la", size },
  { type: "input", blockId: "b", data: "\u0003" },
  { type: "resize", blockId: "b", size },
  { type: "signal", blockId: "b", signal: "INT" },
  { type: "removeBlock", requestId: "r", blockId: "b" },
  { type: "complete", requestId: "r", sessionId: "s", line: "git ch", cursor: 6 },
  { type: "history", requestId: "r", sessionId: "s", query: "", limit: 20 },
  { type: "connectTarget", requestId: "r", targetId: "local" },
  { type: "saveCommand", requestId: "r", line: "git status" },
  { type: "forgetCommand", requestId: "r", line: "git status" },
];

describe("valid messages", () => {
  test.each(validMessages)("$type is accepted as it is", (message) => {
    expect(parseClientMessage(JSON.stringify(message))).toEqual(message);
  });

  test("unknown fields are dropped", () => {
    const parsed = parseClientMessage(
      JSON.stringify({ type: "input", blockId: "b", data: "x", extra: { deep: true } }),
    );

    expect(parsed).toEqual({ type: "input", blockId: "b", data: "x" });
  });
});

describe("invalid messages", () => {
  test.each([
    ["not JSON", "{"],
    ["an array", "[]"],
    ["null", "null"],
    ["no type", JSON.stringify({ requestId: "r" })],
    ["an unknown type", JSON.stringify({ type: "exec", line: "rm -rf /" })],
    ["an inherited type", JSON.stringify({ type: "toString" })],
    ["a missing request id", JSON.stringify({ type: "createSession", targetId: "local" })],
    ["an empty id", JSON.stringify({ type: "createSession", requestId: "", targetId: "local" })],
    [
      "a number for the line",
      JSON.stringify({ type: "run", requestId: "r", sessionId: "s", line: 1, size }),
    ],
    [
      "a terminal of zero columns",
      JSON.stringify({ type: "resize", blockId: "b", size: { cols: 0, rows: 24 } }),
    ],
    [
      "a fractional terminal size",
      JSON.stringify({ type: "resize", blockId: "b", size: { cols: 80.5, rows: 24 } }),
    ],
    ["an unknown signal", JSON.stringify({ type: "signal", blockId: "b", signal: "STOP" })],
    [
      "a saved line longer than 4096 characters",
      JSON.stringify({ type: "saveCommand", requestId: "r", line: "x".repeat(4097) }),
    ],
    ["a saved command without a line", JSON.stringify({ type: "forgetCommand", requestId: "r" })],
    [
      "a cursor beyond the line",
      JSON.stringify({ type: "complete", requestId: "r", sessionId: "s", line: "ls", cursor: 3 }),
    ],
    [
      "a negative history limit",
      JSON.stringify({ type: "history", requestId: "r", sessionId: "s", query: "", limit: -1 }),
    ],
    [
      "an id longer than 128 characters",
      JSON.stringify({ type: "closeSession", requestId: "r", sessionId: "s".repeat(129) }),
    ],
  ])("%s is dropped", (_name, text) => {
    expect(parseClientMessage(text)).toBeUndefined();
  });
});

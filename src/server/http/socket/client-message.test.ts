import { describe, expect, test } from "vitest";
import type { ClientMessage } from "../../../shared/protocol";
import { maxLineLength } from "../../../shared/line-limit";
import { textWriteLimit } from "../../../shared/text-files";
import { parseClientMessage } from "./client-message";

const size = { cols: 80, rows: 24 };

const subscription = {
  endpoint: "https://push.test/phone",
  keys: {
    p256dh: Buffer.alloc(65, 4).toString("base64url"),
    auth: Buffer.alloc(16, 1).toString("base64url"),
  },
};

const place = { sessionId: "s", targetId: "local", path: "/" };

const validMessages: ClientMessage[] = [
  { type: "createSession", requestId: "r", targetId: "local" },
  { type: "closeSession", requestId: "r", sessionId: "s" },
  { type: "attachSession", requestId: "r", sessionId: "s" },
  { type: "run", requestId: "r", sessionId: "s", line: "ls -la", size },
  { type: "readLines", requestId: "r", sessionId: "s", line: "git branch" },
  { type: "runLine", requestId: "r", targetId: "ssh:nas", path: "/a b", line: "df -h" },
  { type: "input", blockId: "b", data: "\u0003" },
  { type: "resize", blockId: "b", size },
  { type: "signal", blockId: "b", signal: "INT" },
  { type: "removeBlock", requestId: "r", blockId: "b" },
  { type: "complete", requestId: "r", sessionId: "s", line: "git ch", cursor: 6 },
  { type: "history", requestId: "r", sessionId: "s", query: "", limit: 20 },
  { type: "browse", requestId: "r", targetId: "local", path: "/home/me/a b" },
  { type: "measureFolder", requestId: "r", targetId: "ssh:nas", path: "/home/me/a b" },
  { type: "readFile", requestId: "r", targetId: "local", path: "/home/me/a b.xml" },
  { type: "statFile", requestId: "r", targetId: "ssh:nas", path: "/a b" },
  { type: "readTextFile", requestId: "r", targetId: "ssh:nas", path: "/a b" },
  { type: "writeTextFile", requestId: "r", targetId: "local", path: "/a", text: "it's\n" },
  { type: "writeTextFile", requestId: "r", targetId: "local", path: "/a", text: "", expected: 1.5 },
  {
    type: "writeTextFile",
    requestId: "r",
    targetId: "local",
    path: "/a",
    text: "",
    expected: "absent",
  },
  { type: "makeDirectory", requestId: "r", targetId: "local", path: "/a/b" },
  { type: "connectTarget", requestId: "r", targetId: "local" },
  { type: "saveCommand", requestId: "r", line: "git status" },
  { type: "forgetCommand", requestId: "r", line: "git status" },
  { type: "notificationKey", requestId: "r" },
  { type: "turnOnNotifications", requestId: "r", subscription, sayHello: true },
  { type: "turnOnNotifications", requestId: "r", subscription, sayHello: false },
  { type: "turnOffNotifications", requestId: "r" },
  { type: "watchSession", sessionId: "s" },
  { type: "watchSession", sessionId: null },
];

describe("valid messages", () => {
  test.each(validMessages)("$type is accepted as it is", (message) => {
    expect(parseClientMessage(JSON.stringify(message))).toEqual(message);
  });

  test.each(["run", "readLines", "runLine", "saveCommand", "forgetCommand"] as const)(
    "%s takes a line as long as the shared limit",
    (type) => {
      const line = "x".repeat(maxLineLength);
      expect(
        parseClientMessage(JSON.stringify({ type, requestId: "r", ...place, line, size })),
      ).toMatchObject({
        type,
        line,
      });
    },
  );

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
      "a terminal of zero columns",
      JSON.stringify({ type: "resize", blockId: "b", size: { cols: 0, rows: 24 } }),
    ],
    [
      "a fractional terminal size",
      JSON.stringify({ type: "resize", blockId: "b", size: { cols: 80.5, rows: 24 } }),
    ],
    ["an unknown signal", JSON.stringify({ type: "signal", blockId: "b", signal: "STOP" })],
  ])("%s is dropped", (_name, text) => {
    expect(parseClientMessage(text)).toBeUndefined();
  });
});

describe("refused requests", () => {
  const tooLongPath = "/" + "x".repeat(4096);

  test.each(["run", "readLines", "runLine", "saveCommand", "forgetCommand", "complete"] as const)(
    "%s with a line over the shared limit answers why",
    (type) => {
      const line = "x".repeat(maxLineLength + 1);
      const text = JSON.stringify({ type, requestId: "r", ...place, line, cursor: 0, size });
      expect(parseClientMessage(text)).toEqual({
        type: "refused",
        requestId: "r",
        reason: "The line is longer than 65536 characters.",
      });
    },
  );

  test.each([
    [
      "a number for the line",
      JSON.stringify({ type: "run", requestId: "r", sessionId: "s", line: 1, size }),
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
    ["a relative path to browse", pathMessage("browse", "src")],
    ["a path to browse with a NUL", pathMessage("browse", "/a\0b")],
    ["a path to browse over 4096 characters", pathMessage("browse", tooLongPath)],
    ["a relative path to measure", pathMessage("measureFolder", "src")],
    ["a path to measure with a NUL", pathMessage("measureFolder", "/a\0b")],
    ["a path to measure over 4096 characters", pathMessage("measureFolder", tooLongPath)],
    ["a relative path to write", writeMessage({ path: "a" })],
    ["a path to write with a NUL", writeMessage({ path: "/a\0b" })],
    ["a write that names no machine", writeMessage({ targetId: "" })],
    ["a write without a text", writeMessage({ text: undefined })],
    ["a text to write over the limit", writeMessage({ text: "x".repeat(textWriteLimit + 1) })],
    ["an expected time that is no time", writeMessage({ expected: "yesterday" })],
    ["an expected time of null", writeMessage({ expected: null })],
    ["a relative path to read", pathMessage("readFile", "a.xml")],
    ["a path to read with a NUL", pathMessage("readFile", "/a\0b")],
    ["a path to read over 4096 characters", pathMessage("readFile", tooLongPath)],
    ["a device without an address", deviceMessage({ endpoint: undefined })],
    ["an address of a device that is none", deviceMessage({ endpoint: "push.test" })],
    ["an address of a device without https", deviceMessage({ endpoint: "http://push.test/a" })],
    [
      "an address of a device over 2048 characters",
      deviceMessage({ endpoint: "https://push.test/" + "x".repeat(2048) }),
    ],
    ["a device without keys", deviceMessage({ keys: undefined })],
    ["a public key of 64 bytes", deviceKeysMessage({ p256dh: "A".repeat(86) })],
    ["a secret of 17 bytes", deviceKeysMessage({ auth: "A".repeat(23) })],
    ["a secret in another alphabet", deviceKeysMessage({ auth: "+".repeat(22) })],
    [
      "a device that does not say whether to say hello",
      JSON.stringify({ type: "turnOnNotifications", requestId: "r", subscription }),
    ],
  ])("%s answers that the request is malformed", (_name, text) => {
    expect(parseClientMessage(text)).toEqual({
      type: "refused",
      requestId: "r",
      reason: "The request is malformed.",
    });
  });
});

function deviceMessage(fields: Record<string, unknown>): string {
  return JSON.stringify({
    type: "turnOnNotifications",
    requestId: "r",
    subscription: { ...subscription, ...fields },
    sayHello: true,
  });
}

function deviceKeysMessage(keys: Record<string, unknown>): string {
  return deviceMessage({ keys: { ...subscription.keys, ...keys } });
}

function writeMessage(fields: Record<string, unknown>): string {
  const message = {
    type: "writeTextFile",
    requestId: "r",
    targetId: "local",
    path: "/a",
    text: "",
  };
  return JSON.stringify({ ...message, ...fields });
}

function pathMessage(type: "browse" | "measureFolder" | "readFile", path: string): string {
  return JSON.stringify({ type, requestId: "r", targetId: "local", path });
}

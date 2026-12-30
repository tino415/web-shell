import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UnopenedReason } from "../../../shared/files";
import type { MachineFacts, TargetSummary } from "../../../shared/machine";
import type { ClientMessage, ServerMessage } from "../../../shared/protocol";
import type { FileFailure } from "../../../shared/text-files";
import { Connection, loggedOutCloseCode } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import type { MachineClient } from "./client";
import { socketMachine } from "./socket-machine";

const facts = { hostname: "box", user: "me", home: "/home/me" } as MachineFacts;
const box: TargetSummary = { id: "local", kind: "local", label: "box", status: "connected", facts };
const nas: TargetSummary = { id: "ssh:nas", kind: "ssh", label: "nas", status: "connected" };

type Asked<T extends ClientMessage["type"]> = Extract<ClientMessage, { type: T }>;

let connection: Connection;
let socket: FakeSocket;
let machine: MachineClient;
let targets: TargetSummary[];

beforeEach(() => {
  const sockets = new FakeSockets();
  connection = new Connection({
    url: "ws://shell/ws",
    openSocket: sockets.openSocket,
    isLoggedIn: async () => false,
  });
  connection.start();
  socket = sockets.latest();
  socket.open();
  targets = [box, nas];
  machine = socketMachine({ connection, targets: () => targets });
});

afterEach(() => connection.stop());

function asked<T extends ClientMessage["type"]>(type: T): Asked<T> {
  const message = socket.lastSent();
  if (message.type !== type) throw new Error(`the server was asked to ${message.type}`);
  return message as Asked<T>;
}

type Answer<T extends ServerMessage["type"]> = Omit<
  Extract<ServerMessage, { type: T }>,
  "requestId"
>;

function answer<T extends ServerMessage["type"]>(message: Answer<T>): void {
  const { requestId } = socket.lastSent() as { requestId: string };
  socket.receive({ ...message, requestId } as unknown as ServerMessage);
}

describe("the machine a path names", () => {
  it("is the server's when the path names none", async () => {
    const read = machine.call("/api/files/read", { path: "/etc/hosts" });
    expect(asked("readTextFile")).toMatchObject({ targetId: "local", path: "/etc/hosts" });
    answer<"textFileRead">({
      type: "textFileRead",
      reading: { done: true, text: "one", modifiedMs: 5 },
    });
    expect(await read).toEqual({ path: "/etc/hosts", text: "one", modifiedMs: 5 });
  });

  it("is the one in front of the path, which the answer keeps", async () => {
    const stat = machine.call("/api/files/stat", { path: "/nas:/etc" });
    expect(asked("statFile")).toMatchObject({ targetId: "ssh:nas", path: "/etc" });
    answer<"fileStat">({
      type: "fileStat",
      stat: { done: true, kind: "directory", size: 1, modifiedMs: 5 },
    });
    expect(await stat).toEqual({ path: "/nas:/etc", kind: "directory", size: 1, modifiedMs: 5 });
  });

  it("is refused when there is none of that name, and no message is sent", async () => {
    await expect(machine.call("/api/files/read", { path: "/tape:/x" })).rejects.toMatchObject({
      code: "invalid-path",
      message: "There is no machine named tape.",
    });
    expect(socket.sent).toEqual([]);
  });
});

describe("the names in a folder", () => {
  const entries = [
    { name: "volume1", kind: "directory", isLink: false, size: null, modifiedAt: null },
  ] as const;

  it("come from the machine in front of the path", async () => {
    const list = machine.call("/api/files/list", { path: "/nas:/etc" });
    expect(asked("browse")).toMatchObject({ targetId: "ssh:nas", path: "/etc" });
    answer<"browsed">({
      type: "browsed",
      reading: { opened: true, entries: [...entries], truncated: true },
    });
    expect(await list).toEqual({ path: "/nas:/etc", entries });
  });

  const refusals: [UnopenedReason, string, string][] = [
    ["missing", "not-found", "Not read: /nas:/d does not exist"],
    ["denied", "permission-denied", "Not read: permission denied for /nas:/d"],
    ["notADirectory", "invalid-path", "Not read: /nas:/d is not a folder"],
    [
      "notConnected",
      "not-connected",
      "Not read: nas is not connected; open a shell on it and try again",
    ],
  ];

  it.each(refusals)("refused as %s fail with the code %s", async (reason, code, message) => {
    const list = machine.call("/api/files/list", { path: "/nas:/d" });
    answer<"browsed">({ type: "browsed", reading: { opened: false, reason } });
    await expect(list).rejects.toMatchObject({ code, message });
  });
});

describe("a write", () => {
  it("carries the text and the time the file was read at", async () => {
    const request = { path: "/nas:/x", text: "two", expectedModifiedMs: 5 };
    const write = machine.call("/api/files/write", request);
    expect(asked("writeTextFile")).toMatchObject({
      targetId: "ssh:nas",
      path: "/x",
      text: "two",
      expected: 5,
    });
    answer<"textFileWritten">({ type: "textFileWritten", writing: { done: true, modifiedMs: 6 } });
    expect(await write).toEqual({ path: "/nas:/x", modifiedMs: 6 });
  });

  it("names no time when the user chose to write anyway", async () => {
    const write = machine.call("/api/files/write", { path: "/x", text: "two" });
    expect(asked("writeTextFile")).not.toHaveProperty("expected");
    answer<"textFileWritten">({ type: "textFileWritten", writing: { done: true, modifiedMs: 6 } });
    await write;
  });

  it("is not sent when the text is too large", async () => {
    const text = "é".repeat(200_001);
    await expect(machine.call("/api/files/write", { path: "/x", text })).rejects.toMatchObject({
      code: "too-large",
      message: "Not saved: the text is over 400 kB",
    });
    expect(socket.sent).toEqual([]);
  });

  const refusals: [FileFailure, string, string][] = [
    ["missing", "not-found", "Not saved: /nas:/d/x does not exist"],
    ["changed", "changed-on-disk", "Not saved: /nas:/d/x changed on disk"],
    ["exists", "exists", "Not saved: /nas:/d/x exists"],
    ["denied", "permission-denied", "Not saved: permission denied for /nas:/d/x or its folder"],
    [
      "notConnected",
      "not-connected",
      "Not saved: nas is not connected; open a shell on it and try again",
    ],
    ["isADirectory", "is-a-directory", "Not saved: /nas:/d/x is a folder"],
  ];

  it.each(refusals)("refused as %s fails with the code %s", async (failure, code, message) => {
    const write = machine.call("/api/files/write", { path: "/nas:/d/x", text: "" });
    answer<"textFileWritten">({ type: "textFileWritten", writing: { done: false, failure } });
    await expect(write).rejects.toMatchObject({ code, message });
  });
});

describe("the home folder", () => {
  it("is the one the server's machine told", async () => {
    expect(await machine.call("/api/machine", {})).toEqual({
      home: "/home/me",
      user: "me",
      host: "box",
    });
  });

  it("waits for the server's machine to connect", async () => {
    targets = [{ ...box, status: "disconnected", facts: undefined }];
    const home = machine.call("/api/machine", {});
    expect(asked("connectTarget")).toMatchObject({ targetId: "local" });
    targets = [box];
    answer<"ok">({ type: "ok" });
    expect(await home).toMatchObject({ home: "/home/me" });
  });
});

describe("a server that does not answer", () => {
  it("is unreachable while the connection is lost", async () => {
    socket.closeFromServer();
    await expect(machine.call("/api/files/read", { path: "/x" })).rejects.toMatchObject({
      code: "unreachable",
    });
  });

  it("says that the login ended", async () => {
    socket.closeFromServer(loggedOutCloseCode);
    await vi.waitFor(() => expect(connection.currentStatus.kind).toBe("loggedOut"));
    await expect(machine.call("/api/files/read", { path: "/x" })).rejects.toMatchObject({
      code: "logged-out",
    });
  });

  it("passes on what the server said went wrong", async () => {
    const read = machine.call("/api/files/read", { path: "/x" });
    answer<"failed">({ type: "failed", message: "took longer than 20000 ms" });
    await expect(read).rejects.toMatchObject({
      code: "failed",
      message: "took longer than 20000 ms",
    });
  });
});

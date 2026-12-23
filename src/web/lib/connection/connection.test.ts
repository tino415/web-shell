import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerMessage, SessionSummary } from "../../../shared/protocol";
import { Connection, RequestFailed, backoffDelayMs, type ConnectionStatus } from "./connection";
import { FakeSockets } from "./fake-socket";

const session: SessionSummary = { id: "s1", targetId: "local", cwd: "/home/me", createdAt: 1 };
const ready = (sessions: SessionSummary[] = [session]): ServerMessage => ({
  type: "ready",
  user: "me",
  targets: [],
  sessions,
});

describe("Connection", () => {
  let sockets: FakeSockets;
  let loggedIn: boolean;
  let connection: Connection;
  let statuses: ConnectionStatus["kind"][];

  beforeEach(() => {
    vi.useFakeTimers();
    sockets = new FakeSockets();
    loggedIn = true;
    connection = new Connection({
      url: "ws://shell/ws",
      openSocket: sockets.openSocket,
      isLoggedIn: async () => loggedIn,
      requestTimeoutMs: 1000,
    });
    statuses = [];
    connection.onStatus((status) => statuses.push(status.kind));
  });

  afterEach(() => {
    connection.stop();
    vi.useRealTimers();
  });

  function startOpen() {
    connection.start();
    sockets.latest().open();
    return sockets.latest();
  }

  it("connects to the given url and reports the connection open", () => {
    startOpen();
    expect(sockets.latest().url).toBe("ws://shell/ws");
    expect(statuses).toEqual(["connecting", "open"]);
  });

  it("answers a request with the message that carries its request id", async () => {
    const socket = startOpen();
    const answer = connection.request({ type: "createSession", targetId: "local" });
    const sent = socket.lastSent();
    expect(sent).toMatchObject({ type: "createSession", targetId: "local" });
    const requestId = "requestId" in sent ? sent.requestId : "";

    socket.receive({ type: "sessionCreated", requestId: "someone-else", session });
    socket.receive({ type: "sessionCreated", requestId, session });

    await expect(answer).resolves.toEqual({ type: "sessionCreated", requestId, session });
  });

  it("gives each request its own id", () => {
    const socket = startOpen();
    void connection.request({ type: "closeSession", sessionId: "a" }).catch(() => undefined);
    void connection.request({ type: "closeSession", sessionId: "b" }).catch(() => undefined);
    const ids = socket.sent.map((message) => ("requestId" in message ? message.requestId : ""));
    expect(new Set(ids).size).toBe(2);
  });

  it("rejects a request the server refused with the server's reason", async () => {
    const socket = startOpen();
    const answer = connection.request({ type: "removeBlock", blockId: "b1" });
    const sent = socket.lastSent();
    socket.receive({
      type: "failed",
      requestId: "requestId" in sent ? sent.requestId : "",
      message: "the block is still running",
    });
    await expect(answer).rejects.toThrow(new RequestFailed("the block is still running"));
  });

  it("rejects a request the server does not answer in time", async () => {
    startOpen();
    const answer = connection.request({ type: "history", sessionId: "s1", query: "", limit: 5 });
    vi.advanceTimersByTime(1000);
    await expect(answer).rejects.toThrow("the server did not answer in time");
  });

  it("refuses a request while not connected", async () => {
    connection.start();
    await expect(connection.request({ type: "connectTarget", targetId: "x" })).rejects.toThrow(
      "not connected",
    );
  });

  it("hands every message to its listeners, answers included", () => {
    const socket = startOpen();
    const seen: string[] = [];
    connection.onMessage((message) => seen.push(message.type));
    socket.receive(ready());
    socket.receive({ type: "ok", requestId: "nobody" });
    expect(seen).toEqual(["ready", "ok"]);
  });

  it("rejects pending requests when the connection drops", async () => {
    const socket = startOpen();
    const answer = connection.request({ type: "attachSession", sessionId: "s1" });
    socket.closeFromServer(1006);
    await expect(answer).rejects.toThrow("the connection was lost");
  });

  it("reconnects with a growing delay", async () => {
    startOpen().closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(0);
    expect(statuses.at(-1)).toBe("waiting");

    await vi.advanceTimersByTimeAsync(backoffDelayMs(0));
    expect(sockets.opened).toHaveLength(2);
    sockets.latest().closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(backoffDelayMs(1) - 1);
    expect(sockets.opened).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets.opened).toHaveLength(3);
  });

  it("starts the delays over once a connection opens again", async () => {
    startOpen().closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(backoffDelayMs(0));
    sockets.latest().closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(backoffDelayMs(1));
    sockets.latest().open();
    sockets.latest().closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(backoffDelayMs(0));
    expect(sockets.opened).toHaveLength(4);
  });

  it("reconnects at once when asked while waiting", async () => {
    startOpen().closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(0);
    connection.reconnectNow();
    expect(sockets.opened).toHaveLength(2);
  });

  it("attaches the open session again after a reconnect", async () => {
    const first = startOpen();
    first.receive(ready());
    void connection.attach("s1").catch(() => undefined);
    first.closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(backoffDelayMs(0));

    const second = sockets.latest();
    second.open();
    second.receive(ready());
    await vi.advanceTimersByTimeAsync(0);

    expect(second.lastSent()).toMatchObject({ type: "attachSession", sessionId: "s1" });
  });

  it("forgets the open session when the server no longer has it", async () => {
    const first = startOpen();
    void connection.attach("s1").catch(() => undefined);
    first.closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(backoffDelayMs(0));

    const second = sockets.latest();
    second.open();
    second.receive(ready([]));
    await vi.advanceTimersByTimeAsync(0);

    expect(second.sent).toEqual([]);
    expect(connection.attachedSessionId).toBeUndefined();
  });

  it("treats close code 4401 as logged out and stops reconnecting", async () => {
    startOpen().closeFromServer(4401);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(statuses.at(-1)).toBe("loggedOut");
    expect(sockets.opened).toHaveLength(1);
  });

  it("treats a refused connection as logged out when the login is gone", async () => {
    loggedIn = false;
    connection.start();
    sockets.latest().closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(statuses.at(-1)).toBe("loggedOut");
    expect(sockets.opened).toHaveLength(1);
  });

  it("keeps retrying a refused connection while the login still holds", async () => {
    connection.start();
    sockets.latest().closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(backoffDelayMs(0));
    expect(sockets.opened).toHaveLength(2);
  });

  it("sends fire-and-forget messages only while open", () => {
    connection.start();
    expect(connection.send({ type: "input", blockId: "b", data: "x" })).toBe(false);
    sockets.latest().open();
    expect(connection.send({ type: "input", blockId: "b", data: "x" })).toBe(true);
    expect(sockets.latest().sent).toEqual([{ type: "input", blockId: "b", data: "x" }]);
  });

  it("closes the socket and stays closed when stopped", async () => {
    const socket = startOpen();
    connection.stop();
    expect(socket.closedByClient).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets.opened).toHaveLength(1);
  });
});

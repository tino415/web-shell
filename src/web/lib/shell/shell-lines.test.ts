import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinesReading } from "../../../shared/lines";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import { linesPrintedBy } from "./shell-lines";

let connection: Connection;
let socket: FakeSocket;

beforeEach(() => {
  const sockets = new FakeSockets();
  connection = new Connection({
    url: "ws://shell/ws",
    openSocket: sockets.openSocket,
    isLoggedIn: async () => true,
  });
  connection.start();
  socket = sockets.latest();
  socket.open();
});

afterEach(() => {
  connection.stop();
  vi.useRealTimers();
});

function answer(reading: LinesReading): void {
  const { requestId } = socket.lastSent() as { requestId: string };
  socket.receive({ type: "linesRead", requestId, reading });
}

describe("the lines a line prints", () => {
  it("are asked of the session and returned", async () => {
    const lines = linesPrintedBy(connection, "s1", "git branch");
    expect(socket.lastSent()).toMatchObject({
      type: "readLines",
      sessionId: "s1",
      line: "git branch",
    });
    answer({ read: true, lines: ["main", "next"] });
    expect(await lines).toEqual(["main", "next"]);
  });

  it.each<[string, LinesReading, string]>([
    [
      "git branch",
      { read: false, reason: "failed", exitCode: 128, said: "fatal: not a git repository" },
      "fatal: not a git repository (status 128 from git branch)",
    ],
    [
      "false",
      { read: false, reason: "failed", exitCode: 1, said: "" },
      "No message and status 1 from false",
    ],
    ["sleep 30", { read: false, reason: "timedOut" }, "No end within 10 seconds for sleep 30"],
    ["seq 1001", { read: false, reason: "tooManyLines" }, "More than 1000 lines from seq 1001"],
    ["yes", { read: false, reason: "tooManyBytes" }, "More than 1 MB from yes"],
  ])("%s that gives none says why", async (line, reading, sentence) => {
    const lines = linesPrintedBy(connection, "s1", line);
    answer(reading);
    await expect(lines).rejects.toMatchObject({ condition: "error", message: sentence });
  });

  it("that do not come back say why", async () => {
    const lines = linesPrintedBy(connection, "s1", "git branch");
    socket.closeFromServer();
    await expect(lines).rejects.toMatchObject({
      condition: "error",
      message: "No answer for git branch: the connection was lost",
    });
  });

  it("are waited for longer than the line may run", async () => {
    vi.useFakeTimers();
    const lines = linesPrintedBy(connection, "s1", "sleep 9");
    await vi.advanceTimersByTimeAsync(24_000);
    answer({ read: true, lines: [] });
    expect(await lines).toEqual([]);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TargetSummary } from "../../../shared/machine";
import type {
  BlockSummary,
  ClientMessage,
  SessionSummary,
  TerminalSize,
} from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import { plainOutput } from "../output/rendered-output";
import { ShellState, type SessionMemory } from "./shell-state.svelte";

const local: TargetSummary = { id: "local", kind: "local", label: "box", status: "connected" };
const remote: TargetSummary = { id: "far", kind: "ssh", label: "far", status: "disconnected" };
const older: SessionSummary = { id: "s-old", targetId: "local", cwd: "/old", createdAt: 1 };
const newer: SessionSummary = { id: "s-new", targetId: "local", cwd: "/new", createdAt: 2 };

class MemoryInTest implements SessionMemory {
  constructor(public sessionId: string | undefined) {}
  recall() {
    return this.sessionId;
  }
  remember(sessionId: string | undefined) {
    this.sessionId = sessionId;
  }
}

function runningBlock(id: string, sessionId: string, size: TerminalSize): BlockSummary {
  return {
    id,
    sessionId,
    line: "top",
    cwd: "/",
    startedAt: 1,
    size,
    state: { status: "running" },
  };
}

function requestIdOf(message: ClientMessage): string {
  return "requestId" in message ? message.requestId : "";
}

describe("ShellState", () => {
  let sockets: FakeSockets;
  let connection: Connection;
  let memory: MemoryInTest;
  let shell: ShellState;

  beforeEach(() => {
    vi.useFakeTimers();
    startRemembering("s-new");
  });

  function startRemembering(sessionId: string | undefined, tappedSessionId?: string): void {
    sockets = new FakeSockets();
    connection = new Connection({
      url: "ws://shell/ws",
      openSocket: sockets.openSocket,
      isLoggedIn: async () => true,
    });
    memory = new MemoryInTest(sessionId);
    shell = new ShellState({
      connection,
      memory,
      tappedSessionId,
      renderer: { render: async (data, size) => plainOutput(data, size.cols) },
    });
  }

  afterEach(() => {
    connection.stop();
    vi.useRealTimers();
  });

  async function connect(
    sessions: SessionSummary[],
    targets = [remote, local],
  ): Promise<FakeSocket> {
    connection.start();
    const socket = sockets.latest();
    socket.open();
    socket.receive({ type: "ready", user: "me", targets, sessions });
    await vi.advanceTimersByTimeAsync(0);
    return socket;
  }

  function attachAnswer(socket: FakeSocket, session: SessionSummary, blocks: BlockSummary[] = []) {
    const attach = socket.lastSent();
    socket.receive({
      type: "sessionAttached",
      requestId: requestIdOf(attach),
      session,
      blocks,
    });
    socket.receive({ type: "sessionReplayed", sessionId: session.id });
  }

  it("starts no session by itself when the server has none", async () => {
    const socket = await connect([]);
    expect(socket.sent).toEqual([]);
    expect(shell.session).toBeUndefined();
    expect(shell.notice).toBeUndefined();
  });

  it("is starting on a machine until its session opens, and keeps why it could not", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);

    const started = shell.startSession("far");
    expect(shell.startingOn.has("far")).toBe(true);
    const create = socket.lastSent();
    socket.receive({
      type: "failed",
      requestId: requestIdOf(create),
      message: "far cannot be reached.",
    });

    expect(await started).toBe(false);
    expect(shell.startingOn.has("far")).toBe(false);
    expect(shell.startFailures.get("far")).toBe("far cannot be reached.");
    expect(shell.notice).toBeUndefined();

    const again = shell.startSession("far");
    expect(shell.startFailures.has("far")).toBe(false);
    const onFar: SessionSummary = { id: "s-far", targetId: "far", cwd: "/home/u", createdAt: 9 };
    socket.receive({
      type: "sessionCreated",
      requestId: requestIdOf(socket.lastSent()),
      session: onFar,
    });
    await vi.advanceTimersByTimeAsync(0);
    attachAnswer(socket, onFar);

    expect(await again).toBe(true);
    expect(shell.session).toEqual(onFar);
  });

  it("forgets why a start failed once the machine connects, not while it stays connected", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    const failStartOn = async (targetId: string, message: string) => {
      const started = shell.startSession(targetId);
      socket.receive({ type: "failed", requestId: requestIdOf(socket.lastSent()), message });
      await started;
    };

    await failStartOn("far", "far cannot be reached.");
    socket.receive({ type: "targetChanged", target: { ...remote, status: "connecting" } });
    expect(shell.startFailures.get("far")).toBe("far cannot be reached.");
    socket.receive({ type: "targetChanged", target: { ...remote, status: "connected" } });
    expect(shell.startFailures.has("far")).toBe(false);

    await failStartOn("local", "no such folder");
    socket.receive({ type: "targetChanged", target: { ...local, label: "box" } });
    expect(shell.startFailures.get("local")).toBe("no such folder");
  });

  describe("a session that is slow to start", () => {
    const onFar: SessionSummary = { id: "s-far", targetId: "far", cwd: "/home/u", createdAt: 9 };

    async function startOnFarWhile(movingOn: (socket: FakeSocket) => void) {
      const socket = await connect([older, newer]);
      attachAnswer(socket, newer);
      const started = shell.startSession("far");
      const create = socket.lastSent();
      movingOn(socket);
      socket.receive({ type: "sessionCreated", requestId: requestIdOf(create), session: onFar });
      await vi.advanceTimersByTimeAsync(0);
      if (shell.sessionId === "s-far") attachAnswer(socket, onFar);
      expect(await started).toBe(true);
      return socket;
    }

    it("opens once ready when the user still waits for it", async () => {
      await startOnFarWhile(() => {});
      expect(shell.sessionId).toBe("s-far");
      expect(shell.notice).toBeUndefined();
    });

    it("stays in the list with a notice when the user has typed meanwhile", async () => {
      await startOnFarWhile(() => (shell.composerLine = "git ch"));
      expect(shell.sessionId).toBe("s-new");
      expect(shell.sessions.map((session) => session.id)).toContain("s-far");
      expect(shell.notice).toBe("The session on far is ready under Show buffers.");
    });

    it("stays in the list with a notice when the user has opened another session", async () => {
      await startOnFarWhile((socket) => {
        void shell.openSession("s-old");
        attachAnswer(socket, older);
      });
      expect(shell.sessionId).toBe("s-old");
      expect(shell.notice).toBe("The session on far is ready under Show buffers.");
    });

    it("leaves the server sending the output of the session on screen", async () => {
      const socket = await startOnFarWhile((socket) => {
        void shell.openSession("s-old");
        attachAnswer(socket, older);
      });
      const attached = socket.sent.filter((message) => message.type === "attachSession");
      expect(attached.map(({ sessionId }) => sessionId)).toEqual(["s-new", "s-old", "s-old"]);
    });
  });

  it("opens the session this browser had on screen before", async () => {
    startRemembering("s-old");
    expect(shell.awaitedSessionId).toBe("s-old");
    const socket = await connect([older, newer]);
    expect(socket.lastSent()).toMatchObject({ type: "attachSession", sessionId: "s-old" });
  });

  it("opens the tapped session in place of the remembered one", async () => {
    startRemembering("s-new", "s-old");
    expect(shell.awaitedSessionId).toBe("s-old");
    await connect([older, newer]);
    expect(shell.sessionId).toBe("s-old");
  });

  it("opens the remembered session when the tapped one is gone", async () => {
    startRemembering("s-new", "s-closed");
    await connect([older, newer]);
    expect(shell.sessionId).toBe("s-new");
  });

  it("opens no session another tab remembered once it stopped waiting for one", async () => {
    startRemembering(undefined);
    const socket = await connect([older, newer]);
    memory.remember("s-new");
    socket.closeFromServer();
    connection.reconnectNow();
    sockets.latest().open();
    sockets.latest().receive({ type: "ready", user: "me", targets: [], sessions: [newer] });
    expect(shell.sessionId).toBeUndefined();
  });

  it("knows whether its sessions are the ones of this connection", async () => {
    startRemembering(undefined);
    connection.start();
    sockets.latest().open();
    expect(shell.sessionsAreCurrent).toBe(false);
    sockets.latest().receive({ type: "ready", user: "me", targets: [], sessions: [] });
    expect(shell.sessionsAreCurrent).toBe(true);
    sockets.latest().closeFromServer();
    expect(shell.sessionsAreCurrent).toBe(false);
  });

  it("opens no other session when the remembered one is gone", async () => {
    startRemembering("s-gone");
    const socket = await connect([older, newer]);
    expect(socket.sent).toEqual([]);
    expect(shell.session).toBeUndefined();
    expect(shell.awaitedSessionId).toBeUndefined();
  });

  it("opens no session when it remembers none", async () => {
    startRemembering(undefined);
    const socket = await connect([older, newer]);
    expect(socket.sent).toEqual([]);
    expect(shell.session).toBeUndefined();
  });

  it("hands over what a machine counted in a folder", async () => {
    const socket = await connect([newer]);
    const measured = shell.measureFolder("far", "/srv");
    const asked = socket.lastSent();
    expect(asked).toMatchObject({ type: "measureFolder", targetId: "far", path: "/srv" });

    const measuring = { measured: true, files: 3, folders: 1, bytes: 9, whole: true } as const;
    socket.receive({ type: "folderMeasured", requestId: requestIdOf(asked), measuring });

    expect(await measured).toEqual(measuring);
  });

  it("stops waiting for the count of a folder after five seconds", async () => {
    await connect([newer]);
    const refused = vi.fn();
    void shell.measureFolder("far", "/srv").catch(refused);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(refused).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refused).toHaveBeenCalledOnce();
  });

  it("runs a line in the open session with the size of the block list", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    shell.setTerminalSize({ cols: 42, rows: 17 }, new Set());

    void shell.run("echo hi");

    expect(socket.lastSent()).toMatchObject({
      type: "run",
      sessionId: "s-new",
      line: "echo hi",
      size: { cols: 42, rows: 17 },
    });
  });

  it("resizes the running blocks when the block list changes width, except those kept", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    const block = (id: string) => ({
      id,
      sessionId: "s-new",
      line: "top",
      cwd: "/",
      startedAt: 1,
      size: { cols: 80, rows: 24 },
      state: { status: "running" as const },
    });
    socket.receive({ type: "blockStarted", block: block("listed") });
    socket.receive({ type: "blockStarted", block: block("full") });

    shell.setTerminalSize({ cols: 50, rows: 20 }, new Set(["full"]));

    expect(socket.sent.filter((message) => message.type === "resize")).toEqual([
      { type: "resize", blockId: "listed", size: { cols: 50, rows: 20 } },
    ]);
  });

  it("keeps blocks of other sessions out of the list", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    socket.receive({
      type: "blockStarted",
      block: {
        id: "elsewhere",
        sessionId: "s-old",
        line: "ls",
        cwd: "/",
        startedAt: 1,
        size: { cols: 80, rows: 24 },
        state: { status: "running" },
      },
    });
    expect(shell.blocks.blocks).toEqual([]);
  });

  it("follows the directory of the open session", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    socket.receive({ type: "sessionChanged", session: { ...newer, cwd: "/tmp" } });
    expect(shell.session?.cwd).toBe("/tmp");
  });

  it("opens no other session when the open one is closed, and remembers it still", async () => {
    const socket = await connect([older, newer]);
    attachAnswer(socket, newer);
    socket.receive({ type: "sessionClosed", sessionId: "s-new" });
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sent.map((message) => message.type)).toEqual(["attachSession"]);
    expect(shell.sessionId).toBeUndefined();
    expect(memory.sessionId).toBe("s-new");
  });

  it("opens no other session when the open one is gone after a reconnect", async () => {
    const first = await connect([older, newer]);
    attachAnswer(first, newer);
    first.closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(1000);
    const second = sockets.latest();
    second.open();
    second.receive({ type: "ready", user: "me", targets: [local], sessions: [older] });
    await vi.advanceTimersByTimeAsync(0);
    expect(second.sent).toEqual([]);
    expect(shell.sessionId).toBeUndefined();
  });

  it("resizes a program of the session it just left", async () => {
    const socket = await connect([older, newer]);
    attachAnswer(socket, newer);
    void shell.openSession("s-old");
    const size = { cols: 40, rows: 10 };
    shell.resizeBlock("b-of-the-left-session", size);
    expect(socket.lastSent()).toEqual({ type: "resize", blockId: "b-of-the-left-session", size });
  });

  it("gives a size changed in another session to the programs that still have the old one", async () => {
    const socket = await connect([older, newer]);
    attachAnswer(socket, newer);
    void shell.openSession("s-old");
    attachAnswer(socket, older);
    shell.setTerminalSize({ cols: 50, rows: 20 }, new Set());

    void shell.openSession("s-new");
    attachAnswer(socket, newer, [
      runningBlock("sized-here", "s-new", { cols: 80, rows: 24 }),
      runningBlock("sized-elsewhere", "s-new", { cols: 190, rows: 50 }),
    ]);

    expect(socket.sent.filter((message) => message.type === "resize")).toEqual([
      { type: "resize", blockId: "sized-here", size: { cols: 50, rows: 20 } },
    ]);
    expect(shell.blocks.find("sized-here")?.summary.size).toEqual({ cols: 50, rows: 20 });
  });

  it("keeps its blocks across a reconnect and attaches the same session again", async () => {
    const first = await connect([newer]);
    attachAnswer(first, newer);
    first.receive({
      type: "blockStarted",
      block: {
        id: "b1",
        sessionId: "s-new",
        line: "sleep 100",
        cwd: "/",
        startedAt: 1,
        size: { cols: 80, rows: 24 },
        state: { status: "running" },
      },
    });
    const block = shell.blocks.find("b1");

    first.closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(1000);
    const second = sockets.latest();
    second.open();
    second.receive({ type: "ready", user: "me", targets: [local], sessions: [newer] });
    await vi.advanceTimersByTimeAsync(0);

    expect(second.sent.map((message) => message.type)).toEqual(["attachSession"]);
    expect(shell.blocks.find("b1")).toBe(block);
  });

  it("answers with the block a line started", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    const running = shell.run("top");
    socket.receive({
      type: "blockStarted",
      requestId: requestIdOf(socket.lastSent()),
      block: runningBlock("b7", "s-new", { cols: 80, rows: 24 }),
    });
    expect(await running).toBe("b7");
  });

  it("answers with no block when no session is open", async () => {
    await connect([]);
    expect(await shell.run("ls")).toBeUndefined();
    expect(shell.notice).toBe("No session is open yet.");
  });

  it("says why a command could not run", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    const running = shell.run("ls");
    socket.receive({
      type: "failed",
      requestId: requestIdOf(socket.lastSent()),
      message: "no such session",
    });
    expect(await running).toBeUndefined();
    expect(shell.notice).toBe("Could not run the command: no such session.");
  });

  it("follows the saved commands the server announces, and asks it to save and forget", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    socket.receive({ type: "savedCommands", commands: [{ line: "make test", savedAt: 4 }] });
    expect(shell.savedLines).toEqual(["make test"]);

    void shell.saveCommand("git status");
    expect(socket.lastSent()).toMatchObject({ type: "saveCommand", line: "git status" });
    void shell.forgetCommand("make test");
    expect(socket.lastSent()).toMatchObject({ type: "forgetCommand", line: "make test" });
  });

  it("says why a command could not be saved", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    const saving = shell.saveCommand("ls");
    socket.receive({
      type: "failed",
      requestId: requestIdOf(socket.lastSent()),
      message: "200 commands are saved already. Remove one first.",
    });
    await saving;
    expect(shell.notice).toBe(
      "Could not save the command: 200 commands are saved already. Remove one first.",
    );
  });

  it("stays connected and says so when the logout does not reach the server", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    const loggedOut = await shell.logOut(async () => {
      throw new Error("offline");
    });
    expect(loggedOut).toBe(false);
    expect(shell.status.kind).toBe("open");
    expect(shell.notice).toBe("The logout did not reach the server. Try again.");
  });

  it("stops the connection once the server has ended the login", async () => {
    const socket = await connect([newer]);
    attachAnswer(socket, newer);
    const loggedOut = await shell.logOut(async () => {});
    expect(loggedOut).toBe(true);
    expect(shell.status.kind).toBe("stopped");
  });

  it("says the server is out of reach from a failed attempt until a socket opens", async () => {
    connection.start();
    expect(shell.serverUnreachable).toBe(false);
    sockets.latest().closeFromServer();
    await vi.waitFor(() => expect(shell.status.kind).toBe("waiting"));
    expect(shell.serverUnreachable).toBe(true);
    connection.reconnectNow();
    expect(shell.status.kind).toBe("connecting");
    expect(shell.serverUnreachable).toBe(true);
    sockets.latest().open();
    expect(shell.serverUnreachable).toBe(false);
  });
});

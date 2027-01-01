import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ServerMessage } from "../../shared/protocol";
import { FakeTarget, MemoryHistory } from "./fake-target";
import { Refusal } from "./refusal";
import { SessionManager, type SessionEvent, type SessionManagerOptions } from "./session-manager";

const size = { cols: 80, rows: 24 };

let target: FakeTarget;
let history: MemoryHistory;
let events: SessionEvent[];

beforeEach(() => {
  vi.useFakeTimers();
  target = new FakeTarget();
  history = new MemoryHistory();
  events = [];
});

afterEach(() => {
  vi.useRealTimers();
});

function createManager(options: Partial<SessionManagerOptions> = {}): SessionManager {
  let nextId = 0;
  const manager = new SessionManager({
    targets: [target],
    history,
    now: () => 1000,
    newId: () => `id-${++nextId}`,
    ...options,
  });
  manager.onEvent((event) => events.push(event));
  return manager;
}

function messagesOfType<T extends ServerMessage["type"]>(type: T) {
  return events
    .map((event) => event.message)
    .filter((message): message is Extract<ServerMessage, { type: T }> => message.type === type);
}

describe("sessions", () => {
  test("creating a session connects the target first and announces both", async () => {
    const manager = createManager();

    const session = await manager.createSession("local");

    expect(session).toEqual({ id: "id-1", targetId: "local", cwd: "/home/owner", createdAt: 1000 });
    expect(target.connectCalls).toBe(1);
    expect(target.openedSessions).toEqual(["id-1"]);
    expect(messagesOfType("targetChanged").map((m) => m.target.status)).toEqual([
      "connecting",
      "connected",
    ]);
    expect(events.at(-1)).toEqual({
      audience: "everyone",
      message: { type: "sessionChanged", session },
    });
    expect(manager.sessionSummaries()).toEqual([session]);
  });

  test("a target that loses its connection by itself is announced at once", async () => {
    const manager = createManager();
    await manager.createSession("local");
    events = [];

    target.changeStatus("disconnected");

    expect(events).toEqual([
      {
        audience: "everyone",
        message: { type: "targetChanged", target: { ...target.summary(), status: "disconnected" } },
      },
    ]);
    expect(manager.targetSummaries()[0]?.status).toBe("disconnected");
  });

  test("a connected target is not connected again", async () => {
    const manager = createManager();
    await manager.createSession("local");
    await manager.createSession("local");

    expect(target.connectCalls).toBe(1);
  });

  test("two parallel connects share one attempt", async () => {
    const manager = createManager();
    await Promise.all([manager.connectTarget("local"), manager.connectTarget("local")]);

    expect(target.connectCalls).toBe(1);
  });

  test("an unknown target or session is refused", async () => {
    const manager = createManager();

    await expect(manager.createSession("elsewhere")).rejects.toThrow(Refusal);
    expect(() => manager.run("missing", "ls", size)).toThrow("no such session");
  });

  test("closing a session hangs up its running blocks and tells everyone", async () => {
    const manager = createManager();
    const session = await manager.createSession("local");
    manager.run(session.id, "sleep 100", size);

    await manager.closeSession(session.id);

    expect(target.lastBlock().signals).toEqual(["HUP"]);
    expect(target.closedSessions).toEqual([session.id]);
    expect(events.at(-1)).toEqual({
      audience: "everyone",
      message: { type: "sessionClosed", sessionId: session.id },
    });
    expect(manager.sessionSummaries()).toEqual([]);
  });

  test("closing a session terminates, then kills a block that ignores the hang up", async () => {
    const manager = createManager({ closeGraceMs: 1000 });
    const session = await manager.createSession("local");
    const block = manager.run(session.id, "trap '' HUP; sleep 100", size);
    const process = target.lastBlock();

    await manager.closeSession(session.id);
    expect(manager.sessionSummaries()).toEqual([]);
    expect(process.signals).toEqual(["HUP"]);
    await vi.advanceTimersByTimeAsync(999);
    expect(process.signals).toEqual(["HUP"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(process.signals).toEqual(["HUP", "TERM"]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(process.signals).toEqual(["HUP", "TERM", "KILL"]);

    manager.signal(block.id, "INT");
    process.exit({ exitCode: null, signal: "SIGKILL" });
    expect(() => manager.signal(block.id, "INT")).toThrow("no such block");
    expect(messagesOfType("blockExited")).toEqual([]);
  });

  test("a block that ends on the hang up gets no further signal", async () => {
    const manager = createManager({ closeGraceMs: 1000 });
    const session = await manager.createSession("local");
    manager.run(session.id, "sleep 100", size);
    const process = target.lastBlock();

    await manager.closeSession(session.id);
    process.exit({ exitCode: null, signal: "SIGHUP" });
    await vi.advanceTimersByTimeAsync(5000);

    expect(process.signals).toEqual(["HUP"]);
  });

  test("the history of a session holds the lines run on its target", async () => {
    const manager = createManager({ targets: [target, new FakeTarget("other")] });
    const session = await manager.createSession("local");
    await history.append({ line: "ls", cwd: "/", targetId: "local", ranAt: 1, exitCode: 0 });
    await history.append({ line: "ls -l", cwd: "/", targetId: "other", ranAt: 2, exitCode: 0 });

    const found = await manager.queryHistory(session.id, "ls", 10);

    expect(found.map((entry) => entry.line)).toEqual(["ls"]);
  });

  test("shutdown disconnects every target", async () => {
    const manager = createManager();
    await manager.shutdown();

    expect(target.disconnectCalls).toBe(1);
  });
});

describe("blocks", () => {
  test("a block starts, streams coalesced output and exits into the history", async () => {
    const manager = createManager();
    const session = await manager.createSession("local");
    events = [];

    const requester = { client: {}, requestId: "request-1" };
    const block = manager.run(session.id, "cd /tmp && ls", size, requester);
    const process = target.lastBlock();
    process.print("a");
    process.print("b");
    await vi.advanceTimersByTimeAsync(16);
    process.print("c");
    target.cwd = "/tmp";
    process.exit({ exitCode: 3, signal: null });
    await vi.advanceTimersByTimeAsync(0);

    expect(process.line).toBe("cd /tmp && ls");
    expect(events[0]).toEqual({
      audience: "attached",
      sessionId: session.id,
      message: { type: "blockStarted", block },
      requester,
    });
    expect(events.map((event) => event.message)).toEqual([
      { type: "blockStarted", block },
      { type: "busySessions", sessionIds: [session.id] },
      { type: "blockOutput", blockId: block.id, offset: 0, data: "ab" },
      { type: "blockOutput", blockId: block.id, offset: 2, data: "c" },
      {
        type: "blockExited",
        block: {
          ...block,
          state: { status: "exited", exitCode: 3, signal: null, endedAt: 1000 },
        },
      },
      { type: "busySessions", sessionIds: [] },
      { type: "sessionChanged", session: { ...session, cwd: "/tmp" } },
    ]);
    expect(
      events.filter((event) => event.audience === "everyone").map(({ message }) => message.type),
    ).toEqual(["busySessions", "busySessions", "sessionChanged"]);
    expect(history.entries).toEqual([
      { line: "cd /tmp && ls", cwd: "/home/owner", targetId: "local", ranAt: 1000, exitCode: 3 },
    ]);
  });

  test("output within one interval goes out as one message", async () => {
    const manager = createManager();
    const session = await manager.createSession("local");
    manager.run(session.id, "yes", size);
    const process = target.lastBlock();

    for (let index = 0; index < 100; index++) process.print("y\n");
    await vi.advanceTimersByTimeAsync(10);
    expect(messagesOfType("blockOutput")).toEqual([]);
    await vi.advanceTimersByTimeAsync(10);

    expect(messagesOfType("blockOutput")).toHaveLength(1);
    expect(messagesOfType("blockOutput")[0]!.data).toBe("y\n".repeat(100));
  });

  test("the directory is not announced when it did not change", async () => {
    const manager = createManager();
    const session = await manager.createSession("local");
    events = [];
    manager.run(session.id, "true", size);
    target.lastBlock().exit();
    await vi.advanceTimersByTimeAsync(0);

    expect(messagesOfType("sessionChanged")).toEqual([]);
  });

  test("a block that ends with its machine's connection does not reconnect for the directory", async () => {
    const manager = createManager();
    const session = await manager.createSession("local");
    manager.run(session.id, "sleep 60", size);
    target.changeStatus("disconnected");
    target.lastBlock().exit({ exitCode: 255, signal: null });
    await vi.advanceTimersByTimeAsync(0);

    expect(target.cwdQuestions).toBe(0);
  });

  test("input, resize and signal reach the running process", async () => {
    const manager = createManager();
    const session = await manager.createSession("local");
    const block = manager.run(session.id, "cat", size);
    const process = target.lastBlock();

    manager.input(block.id, "hello\r");
    manager.resize(block.id, { cols: 40, rows: 10 });
    manager.signal(block.id, "INT");

    expect(process.written).toEqual(["hello\r"]);
    expect(process.sizes).toEqual([{ cols: 40, rows: 10 }]);
    expect(process.signals).toEqual(["INT"]);
    expect(manager.snapshot(session.id).blocks[0]!.size).toEqual({ cols: 40, rows: 10 });
  });

  test("an exited block ignores input and can be removed, a running one cannot", async () => {
    const manager = createManager();
    const session = await manager.createSession("local");
    const block = manager.run(session.id, "cat", size);
    const process = target.lastBlock();

    expect(() => manager.removeBlock(block.id)).toThrow("the block is still running");
    process.exit();
    manager.input(block.id, "late");
    manager.removeBlock(block.id);

    expect(process.written).toEqual([]);
    expect(events.at(-1)).toEqual({
      audience: "attached",
      sessionId: session.id,
      message: { type: "blockRemoved", blockId: block.id },
    });
    expect(manager.snapshot(session.id).blocks).toEqual([]);
    expect(() => manager.input(block.id, "x")).toThrow("no such block");
  });

  test("only the newest exited blocks are kept", async () => {
    const manager = createManager({ maxExitedBlocks: 2 });
    const session = await manager.createSession("local");
    const running = manager.run(session.id, "sleep 100", size);
    const first = manager.run(session.id, "echo 1", size);
    target.lastBlock().exit();
    manager.run(session.id, "echo 2", size);
    target.lastBlock().exit();
    manager.run(session.id, "echo 3", size);
    target.lastBlock().exit();

    expect(messagesOfType("blockRemoved")).toEqual([{ type: "blockRemoved", blockId: first.id }]);
    expect(manager.snapshot(session.id).blocks.map((block) => block.line)).toEqual([
      "sleep 100",
      "echo 2",
      "echo 3",
    ]);
    expect(manager.snapshot(session.id).blocks[0]!.id).toBe(running.id);
  });

  test("the buffer keeps only the newest output, each chunk at its absolute offset", async () => {
    const manager = createManager({ outputCapacity: 10 });
    const session = await manager.createSession("local");
    const block = manager.run(session.id, "seq", size);
    const process = target.lastBlock();

    process.print("abcdef");
    await vi.advanceTimersByTimeAsync(16);
    process.print("ghijkl");
    await vi.advanceTimersByTimeAsync(16);

    expect(manager.snapshot(session.id).output).toEqual([
      { type: "blockOutput", blockId: block.id, offset: 2, data: "cdef" },
      { type: "blockOutput", blockId: block.id, offset: 6, data: "ghijkl" },
    ]);
  });

  test("output still waiting for its interval is flushed before the exit", async () => {
    const manager = createManager();
    const session = await manager.createSession("local");
    manager.run(session.id, "echo hi", size);
    events = [];
    target.lastBlock().print("hi\n");
    target.lastBlock().exit();

    expect(events.map((event) => event.message.type)).toEqual([
      "blockOutput",
      "blockExited",
      "busySessions",
    ]);
  });
});

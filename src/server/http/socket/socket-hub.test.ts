import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { emptyCompletion } from "../../../shared/completion";
import type { DirectoryReading, FileReading, FolderMeasuring } from "../../../shared/files";
import { maxLineLength } from "../../../shared/line-limit";
import { websocketPath, type ClientMessage, type SessionSummary } from "../../../shared/protocol";
import { textWriteLimit } from "../../../shared/text-files";
import { subscriptionsPath } from "../../notifications/subscriptions";
import { FakeDevice, signedClaims } from "../../notifications/test-support";
import { FakeTarget } from "../../session/fake-target";
import { TestClient, startTestServer, testOrigin, type TestServer } from "../test-support";
import { loggedOutCloseCode } from "./socket-hub";

const size = { cols: 80, rows: 24 };

let server: TestServer;
let cookie: string;
const clients: TestClient[] = [];

beforeEach(async () => {
  server = await startTestServer({ options: { completionTimeoutMs: 200 } });
  cookie = await server.enrolledLogin();
});

afterEach(async () => {
  for (const client of clients.splice(0)) client.close();
  await server.close();
});

async function connect(): Promise<TestClient> {
  const client = await server.connect(cookie);
  clients.push(client);
  await client.waitFor("ready");
  return client;
}

async function createSession(client: TestClient): Promise<SessionSummary> {
  client.send({ type: "createSession", requestId: "create", targetId: "local" });
  return (await client.waitFor("sessionCreated")).session;
}

async function connectBesideNas(): Promise<{ client: TestClient; nas: FakeTarget }> {
  const nas = new FakeTarget("ssh:nas", "ssh");
  await server.close();
  server = await startTestServer({ options: { targets: [server.target, nas] } });
  cookie = await server.enrolledLogin();
  return { client: await connect(), nas };
}

describe("the upgrade", () => {
  const socketUrl = () => server.url.replace("http", "ws") + websocketPath;

  test("is refused without an Origin", async () => {
    await expect(TestClient.open(socketUrl(), { Cookie: cookie })).rejects.toThrow(
      "upgrade refused with 403",
    );
  });

  test("is refused from another origin", async () => {
    await expect(
      TestClient.open(socketUrl(), { Origin: "http://evil.test", Cookie: cookie }),
    ).rejects.toThrow("upgrade refused with 403");
  });

  test("is refused without a login cookie", async () => {
    await expect(TestClient.open(socketUrl(), { Origin: testOrigin })).rejects.toThrow(
      "upgrade refused with 401",
    );
  });

  test("is refused with a forged cookie", async () => {
    await expect(
      TestClient.open(socketUrl(), { Origin: testOrigin, Cookie: "web-shell-login=forged" }),
    ).rejects.toThrow("upgrade refused with 401");
  });

  test("is refused when it names another host", async () => {
    await expect(
      TestClient.open(socketUrl(), {
        Host: `evil.test:${server.server.port}`,
        Origin: testOrigin,
        Cookie: cookie,
      }),
    ).rejects.toThrow("upgrade refused with 403");
  });

  test("is refused on another path", async () => {
    await expect(
      TestClient.open(server.url.replace("http", "ws") + "/other", {
        Origin: testOrigin,
        Cookie: cookie,
      }),
    ).rejects.toThrow("upgrade refused with 404");
  });

  test("a login store that cannot be written refuses with 500 and the server stays up", async () => {
    const loginsPath = join(server.home, "logins.json");
    await rm(loginsPath);
    await mkdir(join(loginsPath, "in-the-way"), { recursive: true });
    server.clock.advance(2 * 60 * 60_000);

    await expect(
      TestClient.open(socketUrl(), { Origin: testOrigin, Cookie: cookie }),
    ).rejects.toThrow("upgrade refused with 500");
    expect((await server.get("/api/health")).status).toBe(200);
  });

  test("with the origin and a login, the client is greeted with the state", async () => {
    const client = await connect();

    expect(client.messages[0]).toEqual({
      type: "ready",
      user: "owner",
      targets: [{ id: "local", kind: "local", label: "local", status: "disconnected" }],
      sessions: [],
    });
  });

  test("logging out closes the sockets of that login", async () => {
    const client = await connect();
    await server.post("/api/auth/logout", {}, { Cookie: cookie });

    expect(await client.waitForClose()).toBe(loggedOutCloseCode);
  });
});

describe("files of a machine", () => {
  test("are read, looked at, written and put in new folders without a session", async () => {
    const client = await connect();
    server.target.texts.set("/a", "text");
    const file = { targetId: "local", path: "/a" };

    client.send({ type: "readTextFile", requestId: "read", ...file });
    expect(await client.waitFor("textFileRead")).toEqual({
      type: "textFileRead",
      requestId: "read",
      reading: { done: true, text: "text", modifiedMs: 1 },
    });
    client.send({ type: "statFile", requestId: "stat", ...file });
    expect(await client.waitFor("fileStat")).toMatchObject({
      requestId: "stat",
      stat: { done: true, kind: "file" },
    });
    client.send({ type: "writeTextFile", requestId: "write", ...file, text: "new", expected: 1 });
    expect(await client.waitFor("textFileWritten")).toEqual({
      type: "textFileWritten",
      requestId: "write",
      writing: { done: true, modifiedMs: 2 },
    });
    client.send({ type: "makeDirectory", requestId: "make", targetId: "local", path: "/b" });
    expect(await client.waitFor("directoryMade")).toMatchObject({ making: { done: true } });
    expect(server.target.writes).toEqual([{ path: "/a", text: "new", expected: 1 }]);
    expect(server.target.directoriesMade).toEqual(["/b"]);
  });

  test("a save reaches a machine that has no open session", async () => {
    const { client, nas } = await connectBesideNas();
    client.send({ type: "connectTarget", requestId: "connect", targetId: nas.id });
    await client.waitFor("ok");

    client.send({
      type: "writeTextFile",
      requestId: "write",
      targetId: nas.id,
      path: "/a",
      text: "x",
    });

    expect(await client.waitFor("textFileWritten")).toMatchObject({ writing: { done: true } });
    expect(nas.writes).toEqual([{ path: "/a", text: "x" }]);
    expect(nas.openedSessions).toEqual([]);
  });

  test("a save to a machine that is not connected says so and connects nothing", async () => {
    const { client, nas } = await connectBesideNas();

    client.send({
      type: "writeTextFile",
      requestId: "write",
      targetId: nas.id,
      path: "/a",
      text: "x",
    });

    expect(await client.waitFor("textFileWritten")).toMatchObject({
      writing: { done: false, failure: "notConnected" },
    });
    expect(nas.connectCalls).toBe(0);
    expect(nas.writes).toEqual([]);
  });

  test("a machine lost while it saves counts as not connected", async () => {
    const client = await connect();
    server.target.writeTextFile = async () => {
      server.target.changeStatus("disconnected");
      throw new Error("the agent exited");
    };

    client.send({
      type: "writeTextFile",
      requestId: "write",
      targetId: "local",
      path: "/a",
      text: "x",
    });

    expect(await client.waitFor("textFileWritten")).toMatchObject({
      writing: { done: false, failure: "notConnected" },
    });
  });

  test("a folder and a file of the server's own machine are read without a session", async () => {
    const client = await connect();
    const folder: DirectoryReading = { opened: true, entries: [], truncated: false };
    const text: FileReading = { read: true, text: "one", truncated: false };
    server.target.readings.set("/srv", folder);
    server.target.files.set("/srv/a.txt", text);

    client.send({ type: "browse", requestId: "browse", targetId: "local", path: "/srv" });
    expect((await client.waitFor("browsed")).reading).toEqual(folder);
    client.send({ type: "readFile", requestId: "read", targetId: "local", path: "/srv/a.txt" });
    expect((await client.waitFor("fileRead")).reading).toEqual(text);
    expect(server.target.openedSessions).toEqual([]);
  });

  test("a machine with no session that is not connected is refused and connects nothing", async () => {
    const { client, nas } = await connectBesideNas();

    client.send({ type: "browse", requestId: "browse", targetId: nas.id, path: "/" });
    expect((await client.waitFor("browsed")).reading).toEqual({
      opened: false,
      reason: "notConnected",
    });
    client.send({ type: "readFile", requestId: "read", targetId: nas.id, path: "/a" });
    expect((await client.waitFor("fileRead")).reading).toEqual({
      read: false,
      reason: "notConnected",
    });
    expect(nas.connectCalls).toBe(0);
  });

  test("a folder on a machine that is not connected is not measured", async () => {
    const { client, nas } = await connectBesideNas();

    client.send({ type: "measureFolder", requestId: "measure", targetId: nas.id, path: "/a" });

    expect((await client.waitFor("folderMeasured")).measuring).toEqual({
      measured: false,
      reason: "notConnected",
    });
    expect(nas.connectCalls).toBe(0);
  });

  test("a machine with a session is asked itself after its connection dropped", async () => {
    const { client, nas } = await connectBesideNas();
    client.send({ type: "createSession", requestId: "create", targetId: nas.id });
    await client.waitFor("sessionCreated");
    const folder: DirectoryReading = { opened: true, entries: [], truncated: false };
    const text: FileReading = { read: true, text: "one", truncated: false };
    nas.readings.set("/", folder);
    nas.files.set("/a", text);
    nas.changeStatus("disconnected");

    client.send({ type: "browse", requestId: "browse", targetId: nas.id, path: "/" });
    expect((await client.waitFor("browsed")).reading).toEqual(folder);
    client.send({ type: "readFile", requestId: "read", targetId: nas.id, path: "/a" });
    expect((await client.waitFor("fileRead")).reading).toEqual(text);
  });

  test("a machine lost while it reads a folder fails the request", async () => {
    const client = await connect();
    server.target.browseDirectory = async () => {
      server.target.changeStatus("disconnected");
      throw new Error("the agent exited");
    };

    client.send({ type: "browse", requestId: "browse", targetId: "local", path: "/" });

    expect(await client.waitFor("failed")).toMatchObject({ message: "the agent exited" });
  });

  test("a machine nobody knows fails the request", async () => {
    const client = await connect();
    client.send({ type: "readTextFile", requestId: "read", targetId: "ssh:gone", path: "/a" });
    expect(await client.waitFor("failed")).toMatchObject({ message: "no such target" });
  });

  test("a text at the limit made of characters JSON writes long arrives whole", async () => {
    const client = await connect();
    const text = "\u0001".repeat(textWriteLimit);
    client.send({
      type: "writeTextFile",
      requestId: "write",
      targetId: "local",
      path: "/a",
      text,
    });
    await client.waitFor("textFileWritten");
    expect(server.target.writes[0]!.text === text).toBe(true);
  });
});

describe("sessions and blocks over the socket", () => {
  test("a block runs from start to exit", async () => {
    const client = await connect();
    const session = await createSession(client);

    client.send({ type: "run", requestId: "run-1", sessionId: session.id, line: "ls", size });
    const started = await client.waitFor("blockStarted");
    server.target.lastBlock().print("file\n");
    await client.waitFor("blockOutput");
    server.target.lastBlock().exit({ exitCode: 0, signal: null });
    const exited = await client.waitFor("blockExited");

    expect(started.requestId).toBe("run-1");
    expect(started.block.line).toBe("ls");
    expect(client.ofType("blockOutput")).toEqual([
      { type: "blockOutput", blockId: started.block.id, offset: 0, data: "file\n" },
    ]);
    expect(exited.block.state).toMatchObject({ status: "exited", exitCode: 0 });
  });

  test("the lines a line prints are read in the session and start no block", async () => {
    const client = await connect();
    const session = await createSession(client);
    server.target.captured = { exitCode: 0, stdout: "main\nnext\n", timedOut: false };

    client.send({
      type: "readLines",
      requestId: "lines",
      sessionId: session.id,
      line: "git branch",
    });

    expect(await client.waitFor("linesRead")).toEqual({
      type: "linesRead",
      requestId: "lines",
      reading: { read: true, lines: ["main", "next"] },
    });
    expect(server.target.captures).toMatchObject([{ sessionId: session.id }]);
    expect(server.target.captures[0]!.argv).toContain("git branch");
    expect(server.target.blocks).toEqual([]);
  });

  test("a line run on its own answers with what it printed and starts no block", async () => {
    const client = await connect();
    server.target.captured = { exitCode: 2, stdout: "said\n", timedOut: false };

    client.send({
      type: "runLine",
      requestId: "r",
      targetId: "local",
      path: "/srv",
      line: "df -h",
    });

    expect(await client.waitFor("lineRan")).toEqual({
      type: "lineRan",
      requestId: "r",
      run: { ran: true, output: "said\n", end: { how: "ended", exitCode: 2 } },
    });
    const { captures, openedSessions, closedSessions, blocks } = server.target;
    expect(captures[0]!.argv).toEqual(expect.arrayContaining(["df -h", "/srv"]));
    expect(captures[0]!.sessionId).toBe(openedSessions[0]);
    expect(closedSessions).toEqual(openedSessions);
    expect(blocks).toEqual([]);
  });

  test("a line for a machine that is not connected is not run and connects nothing", async () => {
    const { client, nas } = await connectBesideNas();

    client.send({ type: "runLine", requestId: "r", targetId: nas.id, path: "/", line: "ls" });

    expect((await client.waitFor("lineRan")).run).toEqual({ ran: false, reason: "notConnected" });
    expect(nas.connectCalls).toBe(0);
    expect(nas.captures).toEqual([]);
  });

  test("a browse answers with what the machine read", async () => {
    const client = await connect();
    const session = await createSession(client);
    const reading: DirectoryReading = {
      opened: true,
      entries: [{ name: "etc", kind: "directory", isLink: false, size: 4096, modifiedAt: 1000 }],
      truncated: false,
    };
    server.target.readings.set("/", reading);

    client.send({ type: "browse", requestId: "browse", targetId: "local", path: "/" });

    expect(await client.waitFor("browsed")).toEqual({
      type: "browsed",
      requestId: "browse",
      reading,
    });
  });

  test("a measuring answers with what the machine counted", async () => {
    const client = await connect();
    const measuring: FolderMeasuring = {
      measured: true,
      files: 3,
      folders: 1,
      bytes: 4096,
      whole: false,
    };
    server.target.measurings.set("/srv", measuring);

    client.send({ type: "measureFolder", requestId: "measure", targetId: "local", path: "/srv" });

    expect(await client.waitFor("folderMeasured")).toEqual({
      type: "folderMeasured",
      requestId: "measure",
      measuring,
    });
  });

  test("a read answers with the text of the file", async () => {
    const client = await connect();
    const session = await createSession(client);
    const reading: FileReading = { read: true, text: "<batch/>\n", truncated: false };
    server.target.files.set("/a.xml", reading);

    client.send({ type: "readFile", requestId: "read", targetId: "local", path: "/a.xml" });

    expect(await client.waitFor("fileRead")).toEqual({
      type: "fileRead",
      requestId: "read",
      reading,
    });
  });

  test("input, resize and signal reach the block", async () => {
    const client = await connect();
    const session = await createSession(client);
    client.send({ type: "run", requestId: "run", sessionId: session.id, line: "cat", size });
    const { block } = await client.waitFor("blockStarted");

    client.send({ type: "input", blockId: block.id, data: "hi\r" });
    client.send({ type: "resize", blockId: block.id, size: { cols: 50, rows: 20 } });
    client.send({ type: "signal", blockId: block.id, signal: "INT" });
    const process = server.target.lastBlock();

    await expect.poll(() => process.signals).toEqual(["INT"]);
    expect(process.written).toEqual(["hi\r"]);
    expect(process.sizes).toEqual([{ cols: 50, rows: 20 }]);
  });

  test("two clients on one session both get its block events", async () => {
    const first = await connect();
    const second = await connect();
    const session = await createSession(first);
    second.send({ type: "attachSession", requestId: "attach", sessionId: session.id });
    await second.waitFor("sessionAttached");

    first.send({ type: "run", requestId: "run", sessionId: session.id, line: "date", size });
    await first.waitFor("blockStarted");
    server.target.lastBlock().print("today");
    server.target.lastBlock().exit();

    for (const client of [first, second]) {
      await client.waitFor("blockExited");
      expect(client.ofType("blockOutput").map((message) => message.data)).toEqual(["today"]);
    }
  });

  test("only the client that ran the block gets its request id with the start", async () => {
    const runner = await connect();
    const watcher = await connect();
    const session = await createSession(runner);
    watcher.send({ type: "attachSession", requestId: "r1", sessionId: session.id });
    await watcher.waitFor("sessionAttached");

    runner.send({ type: "run", requestId: "r1", sessionId: session.id, line: "date", size });
    const started = await runner.waitFor("blockStarted");
    const seen = await watcher.waitFor("blockStarted");

    expect(started.requestId).toBe("r1");
    expect(seen).toEqual({ type: "blockStarted", block: started.block });
  });

  test("attaching to another session stops the events of the one before", async () => {
    const client = await connect();
    const first = await createSession(client);
    client.send({ type: "run", requestId: "run", sessionId: first.id, line: "yes", size });
    await client.waitFor("blockStarted");
    const firstBlock = server.target.lastBlock();
    client.send({ type: "createSession", requestId: "second", targetId: "local" });
    const second = (await client.waitFor("sessionCreated", (m) => m.requestId === "second"))
      .session;
    client.send({ type: "attachSession", requestId: "attach", sessionId: second.id });
    await client.waitFor("sessionReplayed");

    firstBlock.print("unseen");
    client.send({ type: "run", requestId: "run-2", sessionId: second.id, line: "date", size });
    await client.waitFor("blockStarted", (m) => m.requestId === "run-2");
    server.target.lastBlock().print("seen");
    await client.waitFor("blockOutput");

    expect(client.ofType("blockOutput").map((message) => message.data)).toEqual(["seen"]);
  });

  test("creating a session or running in one moves the attachment there", async () => {
    const client = await connect();
    const first = await createSession(client);
    const observer = await connect();
    observer.send({ type: "attachSession", requestId: "attach", sessionId: first.id });
    await observer.waitFor("sessionReplayed");
    client.send({ type: "run", requestId: "run", sessionId: first.id, line: "yes", size });
    await client.waitFor("blockStarted");
    const firstBlock = server.target.lastBlock();
    client.send({ type: "createSession", requestId: "second", targetId: "local" });
    await client.waitFor("sessionCreated", (m) => m.requestId === "second");

    firstBlock.print("after create");
    await observer.waitFor("blockOutput", (m) => m.data === "after create");
    client.send({ type: "run", requestId: "run-2", sessionId: first.id, line: "date", size });
    await client.waitFor("blockStarted", (m) => m.requestId === "run-2");
    firstBlock.print("after run");
    await client.waitFor("blockOutput");

    expect(client.ofType("blockOutput").map((message) => message.data)).toEqual(["after run"]);
  });

  test("a client that is not attached gets no block events", async () => {
    const runner = await connect();
    const bystander = await connect();
    const session = await createSession(runner);
    runner.send({ type: "run", requestId: "run", sessionId: session.id, line: "date", size });
    await runner.waitFor("blockStarted");
    server.target.lastBlock().exit();
    await runner.waitFor("blockExited");
    await bystander.waitFor("sessionChanged");

    expect(bystander.ofType("blockStarted")).toEqual([]);
    expect(bystander.ofType("sessionChanged").map((message) => message.session.id)).toEqual([
      session.id,
    ]);
  });

  test("attaching answers the blocks and then replays their output", async () => {
    const runner = await connect();
    const session = await createSession(runner);
    runner.send({ type: "run", requestId: "run", sessionId: session.id, line: "seq 2", size });
    const { block } = await runner.waitFor("blockStarted");
    server.target.lastBlock().print("1\n");
    await runner.waitFor("blockOutput");
    server.target.lastBlock().print("2\n");
    await runner.waitFor("blockOutput", (message) => message.offset === 2);

    const late = await connect();
    late.send({ type: "attachSession", requestId: "attach", sessionId: session.id });
    await late.waitFor("sessionReplayed");

    expect(late.messages.slice(3)).toEqual([
      { type: "sessionAttached", requestId: "attach", session, blocks: [block] },
      { type: "blockOutput", blockId: block.id, offset: 0, data: "1\n" },
      { type: "blockOutput", blockId: block.id, offset: 2, data: "2\n" },
      { type: "sessionReplayed", sessionId: session.id },
    ]);
  });

  test("a client that disconnects loses nothing", async () => {
    const first = await connect();
    const session = await createSession(first);
    first.send({ type: "run", requestId: "run", sessionId: session.id, line: "top", size });
    const { block } = await first.waitFor("blockStarted");
    first.close();
    await first.waitForClose();
    server.target.lastBlock().print("still running");

    const again = await connect();
    expect(again.messages[0]).toMatchObject({ type: "ready", sessions: [session] });
    again.send({ type: "attachSession", requestId: "attach", sessionId: session.id });
    const output = await again.waitFor("blockOutput");

    expect(output).toEqual({
      type: "blockOutput",
      blockId: block.id,
      offset: 0,
      data: "still running",
    });
    expect(server.target.lastBlock().signals).toEqual([]);
  });

  test("every client learns in which sessions a program runs", async () => {
    const runner = await connect();
    const other = await connect();
    const session = await createSession(runner);

    runner.send({ type: "run", requestId: "run", sessionId: session.id, line: "make", size });
    await other.waitFor("busySessions", ({ sessionIds }) => sessionIds.includes(session.id));
    const late = await connect();
    expect((await late.waitFor("busySessions")).sessionIds).toEqual([session.id]);

    server.target.lastBlock().exit();
    await late.waitFor("busySessions", ({ sessionIds }) => sessionIds.length === 0);
  });

  test("closing and removing answer ok and tell the others", async () => {
    const client = await connect();
    const other = await connect();
    const session = await createSession(client);
    client.send({ type: "run", requestId: "run", sessionId: session.id, line: "true", size });
    const { block } = await client.waitFor("blockStarted");
    server.target.lastBlock().exit();
    await client.waitFor("blockExited");

    client.send({ type: "removeBlock", requestId: "remove", blockId: block.id });
    await client.waitFor("ok", (message) => message.requestId === "remove");
    client.send({ type: "closeSession", requestId: "close", sessionId: session.id });
    await client.waitFor("ok", (message) => message.requestId === "close");

    expect(client.ofType("blockRemoved")).toEqual([{ type: "blockRemoved", blockId: block.id }]);
    expect(await other.waitFor("sessionClosed")).toEqual({
      type: "sessionClosed",
      sessionId: session.id,
    });
  });

  test("connecting a target answers ok and announces the target", async () => {
    const client = await connect();
    client.send({ type: "connectTarget", requestId: "connect", targetId: "local" });
    await client.waitFor("ok");

    const changed = await client.waitFor("targetChanged", (m) => m.target.status === "connected");
    expect(changed.target.id).toBe("local");
  });

  test("the history answers the newest matching lines", async () => {
    const client = await connect();
    const session = await createSession(client);
    for (const line of ["make test", "ls", "make build"]) {
      client.send({ type: "run", requestId: line, sessionId: session.id, line, size });
      await client.waitFor("blockStarted", (message) => message.requestId === line);
      server.target.lastBlock().exit();
      await client.waitFor("blockExited", (message) => message.block.line === line);
    }

    await expect
      .poll(async () => {
        client.send({
          type: "history",
          requestId: "h",
          sessionId: session.id,
          query: "make",
          limit: 5,
        });
        const answers = await client.waitFor("historyResult");
        client.messages.splice(client.messages.indexOf(answers), 1);
        return answers.entries.map((entry) => entry.line);
      })
      .toEqual(["make build", "make test"]);
  });
});

describe("saved commands", () => {
  test("arrive right after ready", async () => {
    const client = await server.connect(cookie);
    clients.push(client);

    expect(await client.waitFor("savedCommands")).toEqual({ type: "savedCommands", commands: [] });
    expect(client.messages.map((message) => message.type)).toEqual([
      "ready",
      "busySessions",
      "savedCommands",
    ]);
  });

  test("a saved line is answered ok and announced to every client", async () => {
    const client = await connect();
    const other = await connect();
    client.send({ type: "saveCommand", requestId: "save", line: "git status" });
    await client.waitFor("ok");

    const commands = [{ line: "git status", savedAt: server.clock.time }];
    for (const each of [client, other]) {
      expect(
        await each.waitFor("savedCommands", (message) => message.commands.length === 1),
      ).toEqual({ type: "savedCommands", commands });
    }
  });

  test("a forgotten line is announced without it", async () => {
    const client = await connect();
    client.send({ type: "saveCommand", requestId: "save", line: "git status" });
    await client.waitFor("savedCommands", (message) => message.commands.length === 1);
    client.send({ type: "forgetCommand", requestId: "forget", line: "git status" });

    expect(
      await client.waitFor("savedCommands", (message) => message.commands.length === 0),
    ).toEqual({ type: "savedCommands", commands: [] });
  });

  test("are kept for the next server", async () => {
    const client = await connect();
    client.send({ type: "saveCommand", requestId: "save", line: "make test" });
    await client.waitFor("ok");
    client.close();
    await server.restart();

    const next = await server.connect(cookie);
    clients.push(next);
    expect((await next.waitFor("savedCommands")).commands.map((each) => each.line)).toEqual([
      "make test",
    ]);
  });

  test("a line as long as a run line is saved", async () => {
    const client = await connect();
    const line = "x".repeat(maxLineLength);
    client.send({ type: "saveCommand", requestId: "save", line });

    await client.waitFor("ok", (message) => message.requestId === "save");
  });

  test("a line over the limit is refused with its reason", async () => {
    const client = await connect();
    client.send({ type: "saveCommand", requestId: "save", line: "x".repeat(maxLineLength + 1) });

    expect(await client.waitFor("failed")).toEqual({
      type: "failed",
      requestId: "save",
      message: "The line is longer than 65536 characters.",
    });
  });

  test("an empty line is refused with its reason", async () => {
    const client = await connect();
    client.send({ type: "saveCommand", requestId: "save", line: " " });

    expect(await client.waitFor("failed")).toEqual({
      type: "failed",
      requestId: "save",
      message: "An empty line cannot be saved.",
    });
  });
});

describe("notifications", () => {
  const phone = new FakeDevice("phone");
  const keptDevices = async () =>
    JSON.parse(await readFile(subscriptionsPath(server.home), "utf8")) as unknown[];

  function turnOn(client: TestClient, requestId: string, sayHello = true): void {
    client.send({
      type: "turnOnNotifications",
      requestId,
      subscription: phone.subscription,
      sayHello,
    });
  }

  test("a client asks for the key, turns them on and off", async () => {
    const client = await connect();
    client.send({ type: "notificationKey", requestId: "key" });
    const { key } = await client.waitFor("notificationKey");
    turnOn(client, "on");
    await client.waitFor("ok", (message) => message.requestId === "on");

    const [post] = server.pushService.posts;
    expect(signedClaims(post!, key)).toMatchObject({ sub: "mailto:web-shell@localhost" });
    expect(phone.read(post!)).toMatchObject({ title: "Notifications are on" });
    expect(await keptDevices()).toHaveLength(1);

    client.send({ type: "turnOffNotifications", requestId: "off" });
    await client.waitFor("ok", (message) => message.requestId === "off");
    expect(await keptDevices()).toEqual([]);
  });

  test("a first notification that cannot be sent is answered with the reason", async () => {
    const client = await connect();
    server.pushService.answerWith(500);
    turnOn(client, "on");

    expect(await client.waitFor("failed")).toEqual({
      type: "failed",
      requestId: "on",
      message: "The first notification could not be sent, so this stays off. Try again later.",
    });
  });

  test("a logout forgets the device", async () => {
    const client = await connect();
    turnOn(client, "on", false);
    await client.waitFor("ok");
    await server.post("/api/auth/logout", {}, { Cookie: cookie });

    await vi.waitFor(async () => expect(await keptDevices()).toEqual([]));
  });
});

describe("a command of 30 seconds or more", () => {
  const phone = new FakeDevice("phone");
  let client: TestClient;
  let shell: SessionSummary;

  beforeEach(async () => {
    client = await connect();
    shell = await createSession(client);
    client.send({
      type: "turnOnNotifications",
      requestId: "on",
      subscription: phone.subscription,
      sayHello: false,
    });
    await client.waitFor("ok", (message) => message.requestId === "on");
  });

  async function runALongCommand(): Promise<void> {
    const ran = server.target.blocks.length;
    client.send({ type: "run", requestId: "run", sessionId: shell.id, line: "make release", size });
    await vi.waitFor(() => expect(server.target.blocks).toHaveLength(ran + 1));
    server.clock.advance(252_000);
  }

  async function watch(watcher: TestClient, sessionId: string | null): Promise<void> {
    watcher.send({ type: "watchSession", sessionId });
    watcher.send({ type: "notificationKey", requestId: `after ${sessionId}` });
    await watcher.waitFor(
      "notificationKey",
      (message) => message.requestId === `after ${sessionId}`,
    );
  }

  test("is told to the device when no screen shows its shell", async () => {
    await runALongCommand();
    server.target.lastBlock().exit({ exitCode: 1, signal: null });

    const [post] = await vi.waitFor(() => {
      expect(server.pushService.posts).toHaveLength(1);
      return server.pushService.posts;
    });
    expect(phone.read(post!)).toEqual({
      title: "make release",
      body: "Exit 1 after 4m 12s\n/home/owner on local",
      tag: expect.any(String),
      sessionId: shell.id,
    });
  });

  test("is not told while any client shows its shell, and is again once none does", async () => {
    const other = await connect();
    await watch(other, shell.id);
    await runALongCommand();
    server.target.lastBlock().exit();

    await watch(other, null);
    expect(server.pushService.posts).toEqual([]);
    await runALongCommand();
    server.target.lastBlock().exit();
    await vi.waitFor(() => expect(server.pushService.posts).toHaveLength(1));
  });

  test("is told once the client that showed its shell is gone", async () => {
    const other = await connect();
    await watch(other, shell.id);
    other.close();
    await other.waitForClose();
    await runALongCommand();
    server.target.lastBlock().exit();

    await vi.waitFor(() => expect(server.pushService.posts).toHaveLength(1));
  });

  test("is not told when the server closes and ends it", async () => {
    await runALongCommand();
    const block = server.target.lastBlock();
    server.target.disconnect = async () => block.exit({ exitCode: null, signal: "SIGHUP" });
    await server.close();

    expect(server.pushService.posts).toEqual([]);
  });
});

describe("failures and validation", () => {
  test("a request that fails answers a short message", async () => {
    const client = await connect();
    client.send({ type: "run", requestId: "run", sessionId: "missing", line: "ls", size });

    expect(await client.waitFor("failed")).toEqual({
      type: "failed",
      requestId: "run",
      message: "no such session",
    });
  });

  test("an error from the target answers its first line, never a stack", async () => {
    const client = await connect();
    server.target.openSession = async () => {
      throw new Error("agent did not start\n    at somewhere (file.ts:1:1)");
    };
    client.send({ type: "createSession", requestId: "create", targetId: "local" });

    expect(await client.waitFor("failed")).toEqual({
      type: "failed",
      requestId: "create",
      message: "agent did not start",
    });
  });

  test("malformed messages are dropped and the connection keeps serving", async () => {
    const client = await connect();
    client.send("not json");
    client.send({ type: "exec", requestId: "x", line: "id" });
    client.send({ type: "createSession", requestId: 5, targetId: "local" });
    client.socket.send(
      Buffer.from(JSON.stringify({ type: "connectTarget", requestId: "bin", targetId: "local" })),
      {
        binary: true,
      },
    );
    client.send({ type: "connectTarget", requestId: "good", targetId: "local" });

    await client.waitFor("ok", (message) => message.requestId === "good");
    expect(client.ofType("ok")).toEqual([{ type: "ok", requestId: "good" }]);
    expect(client.ofType("failed")).toEqual([]);
  });
});

describe("completion", () => {
  test("the completer answers through the socket", async () => {
    const client = await connect();
    const session = await createSession(client);
    server.completer.answer = async (cursor) => ({
      ...emptyCompletion(cursor),
      replaceStart: 0,
      candidates: [
        { insertText: "git", label: "git", kind: "command", source: "commands", appendSpace: true },
      ],
    });

    client.send({ type: "complete", requestId: "c", sessionId: session.id, line: "gi", cursor: 2 });
    const answer = await client.waitFor("completion");

    expect(answer.result.candidates.map((candidate) => candidate.insertText)).toEqual(["git"]);
  });

  test("a completion that takes too long answers empty", async () => {
    const client = await connect();
    const session = await createSession(client);
    server.completer.answer = () => new Promise(() => {});

    client.send({ type: "complete", requestId: "c", sessionId: session.id, line: "gi", cursor: 2 });

    expect(await client.waitFor("completion")).toEqual({
      type: "completion",
      requestId: "c",
      result: emptyCompletion(2),
    });
  });
});

describe("liveness", () => {
  test("a client that stops answering pings is dropped", async () => {
    const pinging = await startTestServer({ options: { pingIntervalMs: 50 } });
    const pingCookie = await pinging.enrolledLogin();
    const silent = await TestClient.open(
      pinging.url.replace("http", "ws") + websocketPath,
      { Origin: testOrigin, Cookie: pingCookie },
      { autoPong: false },
    );

    expect(await silent.waitForClose()).toBe(1006);
    await pinging.close();
  });

  test("a socket is closed as logged out once its login expires", async () => {
    const checking = await startTestServer({ options: { loginCheckIntervalMs: 50 } });
    const client = await checking.connect(await checking.enrolledLogin());
    clients.push(client);
    await client.waitFor("ready");

    checking.clock.advance(31 * 24 * 60 * 60_000);

    expect(await client.waitForClose()).toBe(loggedOutCloseCode);
    await checking.close();
  });

  test("a run after the login expired closes the socket and runs nothing", async () => {
    const client = await connect();
    const session = await createSession(client);
    server.clock.advance(31 * 24 * 60 * 60_000);

    client.send({ type: "run", requestId: "run", sessionId: session.id, line: "ls", size });

    expect(await client.waitForClose()).toBe(loggedOutCloseCode);
    expect(server.target.blocks).toEqual([]);
  });

  test("a reading of lines after the login expired closes the socket and runs nothing", async () => {
    const client = await connect();
    const session = await createSession(client);
    server.clock.advance(31 * 24 * 60 * 60_000);

    client.send({ type: "readLines", requestId: "lines", sessionId: session.id, line: "ls" });

    expect(await client.waitForClose()).toBe(loggedOutCloseCode);
    expect(server.target.captures).toEqual([]);
  });

  test("a line run on its own after the login expired closes the socket and runs nothing", async () => {
    const client = await connect();
    server.clock.advance(31 * 24 * 60 * 60_000);

    client.send({ type: "runLine", requestId: "r", targetId: "local", path: "/", line: "ls" });

    expect(await client.waitForClose()).toBe(loggedOutCloseCode);
    expect(server.target.captures).toEqual([]);
  });

  test("a browse after the login expired closes the socket and answers nothing", async () => {
    const client = await connect();
    const session = await createSession(client);
    server.clock.advance(31 * 24 * 60 * 60_000);

    client.send({ type: "browse", requestId: "browse", targetId: "local", path: "/" });

    expect(await client.waitForClose()).toBe(loggedOutCloseCode);
    expect(client.ofType("browsed")).toEqual([]);
  });

  test("a measuring after the login expired closes the socket and answers nothing", async () => {
    const client = await connect();
    server.clock.advance(31 * 24 * 60 * 60_000);

    client.send({ type: "measureFolder", requestId: "measure", targetId: "local", path: "/" });

    expect(await client.waitForClose()).toBe(loggedOutCloseCode);
    expect(client.ofType("folderMeasured")).toEqual([]);
  });

  test("a read after the login expired closes the socket and answers nothing", async () => {
    const client = await connect();
    const session = await createSession(client);
    server.clock.advance(31 * 24 * 60 * 60_000);

    client.send({ type: "readFile", requestId: "read", targetId: "local", path: "/a.xml" });

    expect(await client.waitForClose()).toBe(loggedOutCloseCode);
    expect(client.ofType("fileRead")).toEqual([]);
  });

  test("the socket refuses each of the four messages after log out", async () => {
    const file = { requestId: "file", targetId: "local", path: "/a" };
    const messages: ClientMessage[] = [
      { type: "statFile", ...file },
      { type: "readTextFile", ...file },
      { type: "writeTextFile", ...file, text: "x" },
      { type: "makeDirectory", ...file },
    ];
    server.target.texts.set("/a", "secret");
    const connected = await Promise.all(messages.map(() => connect()));
    server.clock.advance(31 * 24 * 60 * 60_000);

    for (const [index, client] of connected.entries()) {
      client.send(messages[index]!);
      expect(await client.waitForClose()).toBe(loggedOutCloseCode);
      expect(client.messages.map((message) => message.type)).toEqual([
        "ready",
        "busySessions",
        "savedCommands",
      ]);
    }
    expect(server.target.writes).toEqual([]);
    expect(server.target.directoriesMade).toEqual([]);
  });

  test("closing the server closes the sockets and disconnects the targets", async () => {
    const client = await connect();
    await server.close();

    expect(await client.waitForClose()).toBe(1001);
    expect(server.target.disconnectCalls).toBe(1);
    server = await startTestServer();
  });
});

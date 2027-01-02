import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { emptyCompletion } from "../../../shared/completion";
import type { DirectoryReading, FileReading, FolderMeasuring } from "../../../shared/files";
import type { LineRun } from "../../../shared/line-run";
import type {
  ClientMessage,
  RequestId,
  SavedCommand,
  ServerMessage,
  SessionId,
} from "../../../shared/protocol";
import { textWriteLimit, type FileRefusal } from "../../../shared/text-files";
import type { Completer } from "../../completion/completer";
import type { Notifications } from "../../notifications/notifications";
import { Refusal } from "../../session/refusal";
import { lineRunIn } from "../../session/line-run";
import { printedLines } from "../../session/printed-lines";
import type { SavedCommands } from "../../session/saved-commands";
import type { SessionEvent, SessionManager } from "../../session/session-manager";
import type { Target } from "../../target/target";
import { parseClientMessage } from "./client-message";

export interface SocketHubOptions {
  sessions: SessionManager;
  savedCommands: SavedCommands;
  notifications: Pick<Notifications, "key" | "turnOn" | "turnOff">;
  completer: Completer;
  user: string;
  isLoginCurrent: (loginId: string) => boolean;
  loginCheckIntervalMs?: number;
  completionTimeoutMs?: number;
  pingIntervalMs?: number;
  maxBufferedBytes?: number;
}

interface Client {
  socket: WebSocket;
  loginId: string;
  attachedSession: SessionId | undefined;
  watchedSession: SessionId | null;
  alive: boolean;
}

type MessageOfType<T extends ClientMessage["type"]> = Extract<ClientMessage, { type: T }>;

const mostBytesOfACharacterInJson = 6;
const maxMessageBytes = textWriteLimit * mostBytesOfACharacterInJson + 64 * 1024;
const closeGraceMs = 1000;
export const loggedOutCloseCode = 4401;

export class SocketHub {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: maxMessageBytes });
  private readonly clients = new Set<Client>();
  private readonly pingTimer: ReturnType<typeof setInterval>;
  private readonly loginTimer: ReturnType<typeof setInterval>;
  private readonly stopListening: (() => void)[];
  private readonly completionTimeoutMs: number;
  private readonly maxBufferedBytes: number;

  constructor(private readonly options: SocketHubOptions) {
    this.completionTimeoutMs = options.completionTimeoutMs ?? 5000;
    this.maxBufferedBytes = options.maxBufferedBytes ?? 16 * 1024 * 1024;
    this.stopListening = [
      options.sessions.onEvent((event) => this.deliver(event)),
      options.savedCommands.onChange((commands) => this.announceSavedCommands(commands)),
    ];
    this.pingTimer = setInterval(() => this.pingClients(), options.pingIntervalMs ?? 30_000);
    this.pingTimer.unref();
    this.loginTimer = setInterval(
      () => this.closeEndedLogins(),
      options.loginCheckIntervalMs ?? 60_000,
    );
    this.loginTimer.unref();
  }

  accept(request: IncomingMessage, socket: Duplex, head: Buffer, loginId: string): void {
    this.server.handleUpgrade(request, socket, head, (webSocket) =>
      this.connect(webSocket, loginId),
    );
  }

  closeLogin(loginId: string): void {
    for (const client of this.clients) {
      if (client.loginId === loginId) closeAsLoggedOut(client);
    }
  }

  isOnScreen(sessionId: SessionId): boolean {
    return [...this.clients].some((client) => client.watchedSession === sessionId);
  }

  async close(): Promise<void> {
    clearInterval(this.pingTimer);
    clearInterval(this.loginTimer);
    for (const stop of this.stopListening) stop();
    const closed = [...this.clients].map(
      (client) =>
        new Promise<void>((resolve) => {
          client.socket.once("close", () => resolve());
          client.socket.close(1001, "server shutting down");
        }),
    );
    await Promise.race([Promise.all(closed), delay(closeGraceMs)]);
    for (const client of this.clients) client.socket.terminate();
    this.server.close();
  }

  private connect(socket: WebSocket, loginId: string): void {
    const client: Client = {
      socket,
      loginId,
      attachedSession: undefined,
      watchedSession: null,
      alive: true,
    };
    this.clients.add(client);
    socket.on("pong", () => (client.alive = true));
    socket.on("close", () => this.clients.delete(client));
    socket.on("error", () => socket.terminate());
    socket.on("message", (data, isBinary) => {
      if (isBinary) return;
      const message = parseClientMessage(data.toString());
      if (message?.type === "refused") {
        this.send(client, {
          type: "failed",
          requestId: message.requestId,
          message: message.reason,
        });
      } else if (message) void this.handle(client, message);
    });
    const { sessions, savedCommands, user } = this.options;
    this.send(client, {
      type: "ready",
      user,
      targets: sessions.targetSummaries(),
      sessions: sessions.sessionSummaries(),
    });
    this.send(client, { type: "busySessions", sessionIds: sessions.busySessionIds() });
    this.send(client, { type: "savedCommands", commands: savedCommands.list() });
  }

  private async handle(client: Client, message: ClientMessage): Promise<void> {
    try {
      await this.dispatch(client, message);
    } catch (error) {
      if ("requestId" in message) {
        this.send(client, {
          type: "failed",
          requestId: message.requestId,
          message: shortMessage(error),
        });
      }
      if (!(error instanceof Refusal)) console.warn("web-shell:", shortMessage(error));
    }
  }

  private async dispatch(client: Client, message: ClientMessage): Promise<void> {
    const { sessions, notifications } = this.options;
    switch (message.type) {
      case "createSession":
        return this.createSession(client, message);
      case "closeSession":
        await sessions.closeSession(message.sessionId);
        return this.ok(client, message.requestId);
      case "attachSession":
        return this.attach(client, message);
      case "run":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        sessions.targetOfSession(message.sessionId);
        client.attachedSession = message.sessionId;
        sessions.run(message.sessionId, message.line, message.size, {
          client,
          requestId: message.requestId,
        });
        return;
      case "readLines":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.readLines(client, message);
      case "runLine":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.runLine(client, message);
      case "input":
        return sessions.input(message.blockId, message.data);
      case "resize":
        return sessions.resize(message.blockId, message.size);
      case "signal":
        return sessions.signal(message.blockId, message.signal);
      case "removeBlock":
        sessions.removeBlock(message.blockId);
        return this.ok(client, message.requestId);
      case "complete":
        return this.complete(client, message);
      case "history":
        return this.history(client, message);
      case "browse":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.browse(client, message);
      case "measureFolder":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.measureFolder(client, message);
      case "readFile":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.readFile(client, message);
      case "statFile":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.statFile(client, message);
      case "readTextFile":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.readTextFile(client, message);
      case "writeTextFile":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.writeTextFile(client, message);
      case "makeDirectory":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.makeDirectory(client, message);
      case "connectTarget":
        await sessions.connectTarget(message.targetId);
        return this.ok(client, message.requestId);
      case "saveCommand":
        await this.options.savedCommands.save(message.line);
        return this.ok(client, message.requestId);
      case "forgetCommand":
        await this.options.savedCommands.forget(message.line);
        return this.ok(client, message.requestId);
      case "notificationKey":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        return this.notificationKey(client, message);
      case "turnOnNotifications":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        await notifications.turnOn(client.loginId, message.subscription, message.sayHello);
        return this.ok(client, message.requestId);
      case "turnOffNotifications":
        if (!this.options.isLoginCurrent(client.loginId)) return closeAsLoggedOut(client);
        await notifications.turnOff(client.loginId);
        return this.ok(client, message.requestId);
      case "watchSession":
        client.watchedSession = message.sessionId;
        return;
    }
  }

  private async createSession(client: Client, message: MessageOfType<"createSession">) {
    const session = await this.options.sessions.createSession(message.targetId);
    client.attachedSession = session.id;
    this.send(client, { type: "sessionCreated", requestId: message.requestId, session });
  }

  private attach(client: Client, message: MessageOfType<"attachSession">): void {
    const snapshot = this.options.sessions.snapshot(message.sessionId);
    client.attachedSession = message.sessionId;
    this.send(client, {
      type: "sessionAttached",
      requestId: message.requestId,
      session: snapshot.session,
      blocks: snapshot.blocks,
    });
    for (const output of snapshot.output) this.send(client, output);
    this.send(client, { type: "sessionReplayed", sessionId: message.sessionId });
  }

  private async readLines(client: Client, message: MessageOfType<"readLines">): Promise<void> {
    const target = this.options.sessions.targetOfSession(message.sessionId);
    const reading = await printedLines(target, message.sessionId, message.line);
    this.send(client, { type: "linesRead", requestId: message.requestId, reading });
  }

  private async runLine(client: Client, message: MessageOfType<"runLine">): Promise<void> {
    const target = await this.targetToRead(message.targetId);
    const run: LineRun = target
      ? await lineRunIn(target, message.path, message.line)
      : { ran: false, reason: "notConnected" };
    this.send(client, { type: "lineRan", requestId: message.requestId, run });
  }

  private async complete(client: Client, message: MessageOfType<"complete">): Promise<void> {
    const target = this.options.sessions.targetOfSession(message.sessionId);
    const request = { line: message.line, cursor: message.cursor };
    const result = await withTimeout(
      this.options.completer.complete(target, message.sessionId, request),
      this.completionTimeoutMs,
      () => emptyCompletion(message.cursor),
    );
    this.send(client, { type: "completion", requestId: message.requestId, result });
  }

  private async history(client: Client, message: MessageOfType<"history">): Promise<void> {
    const entries = await this.options.sessions.queryHistory(
      message.sessionId,
      message.query,
      message.limit,
    );
    this.send(client, { type: "historyResult", requestId: message.requestId, entries });
  }

  private async browse(client: Client, message: MessageOfType<"browse">): Promise<void> {
    const target = await this.targetToRead(message.targetId);
    const reading: DirectoryReading = target
      ? await target.browseDirectory(message.path)
      : { opened: false, reason: "notConnected" };
    this.send(client, { type: "browsed", requestId: message.requestId, reading });
  }

  private async measureFolder(
    client: Client,
    message: MessageOfType<"measureFolder">,
  ): Promise<void> {
    const target = await this.targetToRead(message.targetId);
    const measuring: FolderMeasuring = target
      ? await target.measureFolder(message.path)
      : { measured: false, reason: "notConnected" };
    this.send(client, { type: "folderMeasured", requestId: message.requestId, measuring });
  }

  private async readFile(client: Client, message: MessageOfType<"readFile">): Promise<void> {
    const target = await this.targetToRead(message.targetId);
    const reading: FileReading = target
      ? await target.readFile(message.path)
      : { read: false, reason: "notConnected" };
    this.send(client, { type: "fileRead", requestId: message.requestId, reading });
  }

  private async targetToRead(targetId: string): Promise<Target | undefined> {
    const { sessions } = this.options;
    return sessions.targetWithSession(targetId) ?? sessions.connectedTarget(targetId);
  }

  private async statFile(client: Client, message: MessageOfType<"statFile">): Promise<void> {
    const stat = await this.onMachine(message.targetId, (target) => target.statFile(message.path));
    this.send(client, { type: "fileStat", requestId: message.requestId, stat });
  }

  private async readTextFile(
    client: Client,
    message: MessageOfType<"readTextFile">,
  ): Promise<void> {
    const reading = await this.onMachine(message.targetId, (target) =>
      target.readTextFile(message.path),
    );
    this.send(client, { type: "textFileRead", requestId: message.requestId, reading });
  }

  private async writeTextFile(
    client: Client,
    message: MessageOfType<"writeTextFile">,
  ): Promise<void> {
    const writing = await this.onMachine(message.targetId, (target) =>
      target.writeTextFile(message.path, message.text, message.expected),
    );
    this.send(client, { type: "textFileWritten", requestId: message.requestId, writing });
  }

  private async makeDirectory(
    client: Client,
    message: MessageOfType<"makeDirectory">,
  ): Promise<void> {
    const making = await this.onMachine(message.targetId, (target) =>
      target.makeDirectory(message.path),
    );
    this.send(client, { type: "directoryMade", requestId: message.requestId, making });
  }

  private async notificationKey(
    client: Client,
    { requestId }: MessageOfType<"notificationKey">,
  ): Promise<void> {
    const key = await this.options.notifications.key();
    this.send(client, { type: "notificationKey", requestId, key });
  }

  private async onMachine<Answer>(
    targetId: string,
    ask: (target: Target) => Promise<Answer>,
  ): Promise<Answer | FileRefusal> {
    const target = await this.options.sessions.connectedTarget(targetId);
    if (!target) return notConnected;
    try {
      return await ask(target);
    } catch (error) {
      if (target.summary().status !== "connected") return notConnected;
      throw error;
    }
  }

  private ok(client: Client, requestId: RequestId): void {
    this.send(client, { type: "ok", requestId });
  }

  private announceSavedCommands(commands: SavedCommand[]): void {
    const text = JSON.stringify({ type: "savedCommands", commands } satisfies ServerMessage);
    for (const client of this.clients) this.sendText(client, text);
  }

  private deliver(event: SessionEvent): void {
    const text = JSON.stringify(event.message);
    for (const client of this.clients) {
      if (event.audience === "attached" && client.attachedSession !== event.sessionId) continue;
      if ("requester" in event && event.requester.client === client) {
        this.send(client, { ...event.message, requestId: event.requester.requestId });
      } else {
        this.sendText(client, text);
      }
    }
    if (event.message.type === "sessionClosed") {
      for (const client of this.clients) {
        if (client.attachedSession === event.message.sessionId) client.attachedSession = undefined;
      }
    }
  }

  private send(client: Client, message: ServerMessage): void {
    this.sendText(client, JSON.stringify(message));
  }

  private sendText(client: Client, text: string): void {
    if (client.socket.readyState !== WebSocket.OPEN) return;
    if (client.socket.bufferedAmount > this.maxBufferedBytes) {
      client.socket.terminate();
      return;
    }
    client.socket.send(text);
  }

  private closeEndedLogins(): void {
    for (const client of this.clients) {
      if (!this.options.isLoginCurrent(client.loginId)) closeAsLoggedOut(client);
    }
  }

  private pingClients(): void {
    for (const client of this.clients) {
      if (!client.alive) {
        client.socket.terminate();
        continue;
      }
      client.alive = false;
      client.socket.ping();
    }
  }
}

const notConnected: FileRefusal = { done: false, failure: "notConnected" };

function closeAsLoggedOut(client: Client): void {
  client.socket.close(loggedOutCloseCode, "logged out");
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number, fallback: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback()), timeoutMs);
  });
  try {
    return await Promise.race([work, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms).unref());
}

function shortMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const firstLine = message.split("\n")[0]!.trim();
  return (firstLine || "failed").slice(0, 200);
}

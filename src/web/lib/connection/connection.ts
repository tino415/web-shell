import type { ClientMessage, RequestId, ServerMessage, SessionId } from "../../../shared/protocol";

export type ConnectionStatus =
  | { kind: "connecting" }
  | { kind: "open" }
  | { kind: "waiting"; retryAt: number }
  | { kind: "loggedOut" }
  | { kind: "stopped" };

export interface SocketEvents {
  open(): void;
  message(data: string): void;
  close(code: number): void;
}

export interface OpenedSocket {
  send(data: string): void;
  close(): void;
}

export type OpenSocket = (url: string, events: SocketEvents) => OpenedSocket;

export interface ConnectionOptions {
  url: string;
  openSocket: OpenSocket;
  isLoggedIn: () => Promise<boolean>;
  requestTimeoutMs?: number;
  retryDelayMs?: (attempt: number) => number;
  now?: () => number;
}

type RequestMessage = Extract<ClientMessage, { requestId: RequestId }>;
type RequestType = RequestMessage["type"];
type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type Request = Without<RequestMessage, "requestId">;
export type FireAndForget = Exclude<ClientMessage, { requestId: RequestId }>;

type MessageOf<K extends ServerMessage["type"]> = Extract<ServerMessage, { type: K }>;
export interface AnswerTo {
  createSession: MessageOf<"sessionCreated">;
  closeSession: MessageOf<"ok">;
  attachSession: MessageOf<"sessionAttached">;
  run: MessageOf<"blockStarted">;
  readLines: MessageOf<"linesRead">;
  runLine: MessageOf<"lineRan">;
  removeBlock: MessageOf<"ok">;
  complete: MessageOf<"completion">;
  history: MessageOf<"historyResult">;
  browse: MessageOf<"browsed">;
  measureFolder: MessageOf<"folderMeasured">;
  readFile: MessageOf<"fileRead">;
  statFile: MessageOf<"fileStat">;
  readTextFile: MessageOf<"textFileRead">;
  writeTextFile: MessageOf<"textFileWritten">;
  makeDirectory: MessageOf<"directoryMade">;
  connectTarget: MessageOf<"ok">;
  saveCommand: MessageOf<"ok">;
  forgetCommand: MessageOf<"ok">;
  notificationKey: MessageOf<"notificationKey">;
  turnOnNotifications: MessageOf<"ok">;
  turnOffNotifications: MessageOf<"ok">;
}

export class RequestFailed extends Error {
  override readonly name = "RequestFailed";
}

export class RequestRefused extends RequestFailed {}

export const loggedOutCloseCode = 4401;
const defaultRequestTimeoutMs = 15_000;

export function backoffDelayMs(attempt: number): number {
  return Math.min(500 * 2 ** attempt, 15_000);
}

interface PendingRequest {
  resolve(message: ServerMessage): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

export class Connection {
  private socket: OpenedSocket | undefined;
  private status: ConnectionStatus = { kind: "stopped" };
  private failedAttempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private nextRequestNumber = 1;
  private readonly pending = new Map<RequestId, PendingRequest>();
  private readonly messageListeners = new Set<(message: ServerMessage) => void>();
  private readonly statusListeners = new Set<(status: ConnectionStatus) => void>();
  private attachedSession: SessionId | undefined;
  private readonly now: () => number;

  constructor(private readonly options: ConnectionOptions) {
    this.now = options.now ?? Date.now;
  }

  get currentStatus(): ConnectionStatus {
    return this.status;
  }

  get attachedSessionId(): SessionId | undefined {
    return this.attachedSession;
  }

  onMessage(listener: (message: ServerMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onStatus(listener: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  start(): void {
    if (this.status.kind !== "stopped" && this.status.kind !== "loggedOut") return;
    this.failedAttempts = 0;
    this.open();
  }

  stop(): void {
    this.cancelRetry();
    this.setStatus({ kind: "stopped" });
    this.dropSocket();
  }

  reconnectNow(): void {
    if (this.status.kind !== "waiting") return;
    this.cancelRetry();
    this.open();
  }

  request<M extends Request>(message: M, timeoutMs?: number): Promise<AnswerTo[M["type"]]> {
    const requestId = `r${this.nextRequestNumber++}`;
    if (!this.socket || this.status.kind !== "open") {
      return Promise.reject(new RequestFailed("not connected"));
    }
    const socket = this.socket;
    return new Promise<AnswerTo[M["type"]]>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.pending.delete(requestId);
          reject(new RequestFailed("the server did not answer in time"));
        },
        timeoutMs ?? this.options.requestTimeoutMs ?? defaultRequestTimeoutMs,
      );
      this.pending.set(requestId, {
        resolve: (answer) => resolve(answer as AnswerTo[M["type"]]),
        reject,
        timer,
      });
      socket.send(JSON.stringify({ ...message, requestId }));
    });
  }

  send(message: FireAndForget): boolean {
    if (!this.socket || this.status.kind !== "open") return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  async attach(sessionId: SessionId): Promise<AnswerTo["attachSession"]> {
    this.attachedSession = sessionId;
    return this.request({ type: "attachSession", sessionId });
  }

  detach(): void {
    this.attachedSession = undefined;
  }

  private open(): void {
    this.setStatus({ kind: "connecting" });
    let opened = false;
    const socket = this.options.openSocket(this.options.url, {
      open: () => {
        if (this.socket !== socket) return;
        opened = true;
        this.failedAttempts = 0;
        this.setStatus({ kind: "open" });
      },
      message: (data) => {
        if (this.socket === socket) this.receive(data);
      },
      close: (code) => {
        if (this.socket !== socket) return;
        this.socket = undefined;
        this.rejectPending("the connection was lost");
        void this.afterClose(code, opened);
      },
    });
    this.socket = socket;
  }

  private async afterClose(code: number, opened: boolean): Promise<void> {
    if (code === loggedOutCloseCode) return this.loggedOut();
    if (!opened && !(await this.stillLoggedIn())) return this.loggedOut();
    if (this.status.kind === "stopped" || this.status.kind === "loggedOut") return;
    this.scheduleRetry();
  }

  private async stillLoggedIn(): Promise<boolean> {
    try {
      return await this.options.isLoggedIn();
    } catch {
      return true;
    }
  }

  private loggedOut(): void {
    this.cancelRetry();
    this.attachedSession = undefined;
    this.dropSocket();
    this.setStatus({ kind: "loggedOut" });
  }

  private scheduleRetry(): void {
    const delay = (this.options.retryDelayMs ?? backoffDelayMs)(this.failedAttempts);
    this.failedAttempts += 1;
    this.setStatus({ kind: "waiting", retryAt: this.now() + delay });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.open();
    }, delay);
  }

  private receive(data: string): void {
    const message = parseServerMessage(data);
    if (!message) return;
    if (message.type === "ready") this.reattach(message);
    for (const listener of this.messageListeners) listener(message);
    if ("requestId" in message && message.requestId !== undefined) {
      this.answer(message.requestId, message);
    }
  }

  private reattach(ready: MessageOf<"ready">): void {
    const sessionId = this.attachedSession;
    if (sessionId === undefined) return;
    if (!ready.sessions.some((session) => session.id === sessionId)) {
      this.attachedSession = undefined;
      return;
    }
    queueMicrotask(() => {
      this.attach(sessionId).catch(() => undefined);
    });
  }

  private answer(requestId: RequestId, message: ServerMessage): void {
    const pending = this.pending.get(requestId);
    if (!pending) return;
    this.pending.delete(requestId);
    clearTimeout(pending.timer);
    if (message.type === "failed") pending.reject(new RequestRefused(message.message));
    else pending.resolve(message);
  }

  private rejectPending(reason: string): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new RequestFailed(reason));
    }
    this.pending.clear();
  }

  private dropSocket(): void {
    const socket = this.socket;
    this.socket = undefined;
    this.rejectPending("the connection was closed");
    socket?.close();
  }

  private cancelRetry(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private setStatus(status: ConnectionStatus): void {
    this.status = status;
    for (const listener of this.statusListeners) listener(status);
  }
}

function parseServerMessage(data: string): ServerMessage | undefined {
  try {
    const value: unknown = JSON.parse(data);
    if (typeof value === "object" && value !== null && "type" in value) {
      return value as ServerMessage;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

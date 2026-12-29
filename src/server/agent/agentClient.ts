import { randomBytes } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import {
  AgentProtocolError,
  ReplyParser,
  encodeRequest,
  splitFields,
  type AgentReply,
  type RequestField,
} from "./wire";

export interface AgentProcess {
  readonly input: Writable;
  readonly output: Readable;
  readonly diagnostics: Readable | null;
  readonly pid: number | undefined;
  readonly exited: Promise<void>;
  terminate(): void;
  describeExit?(): string;
}

export type StartAgent = () => AgentProcess | Promise<AgentProcess>;

export interface AgentHello {
  runtimeDirectory: string;
  bashPath: string;
  bashVersion: string;
  sessionsDirectory: string;
}

export type AgentChange =
  | { kind: "starting" }
  | { kind: "ready" }
  | { kind: "ended" }
  | { kind: "failedToStart"; reason: string };

export interface AgentClientOptions {
  defaultTimeoutMs?: number;
  graceMs?: number;
  keepSessionsWhenCutOff?: boolean;
  clientId?: () => string;
  sessionsInUse?: () => readonly string[];
}

const goodbyeTimeoutMs = 2_000;

export class AgentTimeoutError extends Error {}

export class AgentFailure extends Error {}

interface LiveAgent {
  connection: AgentConnection;
  hello: AgentHello;
}

export class AgentClient {
  readonly #startAgent: StartAgent;
  readonly #defaultTimeoutMs: number;
  readonly #graceMs: number;
  readonly #keepSessionsWhenCutOff: boolean;
  readonly #clientId: () => string;
  readonly #sessionsInUse: () => readonly string[];
  #live: LiveAgent | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  #generation = 0;
  readonly #changeListeners = new Set<(change: AgentChange) => void>();

  constructor(startAgent: StartAgent, options: AgentClientOptions = {}) {
    this.#startAgent = startAgent;
    this.#defaultTimeoutMs = options.defaultTimeoutMs ?? 10_000;
    this.#graceMs = options.graceMs ?? 2_000;
    this.#keepSessionsWhenCutOff = options.keepSessionsWhenCutOff ?? false;
    const ownId = randomBytes(16).toString("hex");
    this.#clientId = options.clientId ?? (() => ownId);
    this.#sessionsInUse = options.sessionsInUse ?? (() => []);
  }

  get generation(): number {
    return this.#generation;
  }

  get hello(): AgentHello | null {
    return this.#live?.connection.isAlive ? this.#live.hello : null;
  }

  get processId(): number | undefined {
    return this.#live?.connection.process.pid;
  }

  onChange(listener: (change: AgentChange) => void): () => void {
    this.#changeListeners.add(listener);
    return () => this.#changeListeners.delete(listener);
  }

  start(): Promise<AgentHello> {
    return this.#enqueue(async () => (await this.#liveAgent()).hello);
  }

  request(
    request: string,
    fields: readonly RequestField[] = [],
    timeoutMs?: number,
  ): Promise<Buffer> {
    return this.#enqueue(async () => {
      const { connection } = await this.#liveAgent();
      return this.#exchange(connection, request, fields, timeoutMs ?? this.#defaultTimeoutMs);
    });
  }

  stop(): Promise<void> {
    return this.#enqueue(async () => {
      const live = this.#live;
      this.#live = null;
      await live?.connection.close();
    });
  }

  #enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(work);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  async #liveAgent(): Promise<LiveAgent> {
    if (this.#live?.connection.isAlive) return this.#live;
    this.#live?.connection.kill();
    this.#live = null;
    this.#tell({ kind: "starting" });
    let live: LiveAgent;
    try {
      live = await this.#startAndGreet();
    } catch (error) {
      this.#tell({ kind: "failedToStart", reason: errorText(error) });
      throw error;
    }
    this.#live = live;
    this.#tellWhenEnded(live.connection);
    this.#tell({ kind: "ready" });
    return live;
  }

  async #startAndGreet(): Promise<LiveAgent> {
    const connection = new AgentConnection(await this.#startAgent());
    this.#generation += 1;
    try {
      const hello = parseHello(
        await this.#exchange(
          connection,
          "hello",
          [
            this.#clientId(),
            this.#keepSessionsWhenCutOff ? "keep-when-cut-off" : "",
            ...this.#sessionsInUse(),
          ],
          this.#defaultTimeoutMs,
        ),
      );
      return { connection, hello };
    } catch (error) {
      connection.kill();
      throw error;
    }
  }

  #tellWhenEnded(connection: AgentConnection): void {
    void connection.process.exited.then(() => {
      const replacedSince = this.#live !== null && this.#live.connection !== connection;
      if (!replacedSince) this.#tell({ kind: "ended" });
    });
  }

  #tell(change: AgentChange): void {
    for (const listener of this.#changeListeners) listener(change);
  }

  async #exchange(
    connection: AgentConnection,
    request: string,
    fields: readonly RequestField[],
    timeoutMs: number,
  ): Promise<Buffer> {
    let reply: AgentReply;
    try {
      reply = await connection.exchange(request, fields, timeoutMs, timeoutMs + this.#graceMs);
    } catch (error) {
      if (error instanceof AgentTimeoutError || error instanceof AgentProtocolError) {
        this.#restartOnNextRequest(connection);
      }
      throw error;
    }
    if (reply.status === "ok") return reply.payload;
    if (reply.status === "timeout") {
      throw new AgentTimeoutError(`${request} took longer than ${timeoutMs} ms`);
    }
    throw new AgentFailure(`${request} failed: ${reply.payload.toString("utf8").trim()}`);
  }

  #restartOnNextRequest(connection: AgentConnection): void {
    connection.kill();
    if (this.#live?.connection === connection) this.#live = null;
  }
}

function parseHello(payload: Buffer): AgentHello {
  const [runtimeDirectory = "", bashPath = "", bashVersion = "", sessionsDirectory = ""] =
    splitFields(payload);
  return { runtimeDirectory, bashPath, bashVersion, sessionsDirectory };
}

interface WaitingRequest {
  id: number;
  resolve(reply: AgentReply): void;
  reject(error: Error): void;
}

class AgentConnection {
  readonly process: AgentProcess;
  readonly #parser = new ReplyParser();
  #alive = true;
  #nextId = 1;
  #waiting: WaitingRequest | null = null;
  #diagnostics = "";

  constructor(process: AgentProcess) {
    this.process = process;
    process.output.on("data", (chunk: Buffer) => this.#receive(chunk));
    process.diagnostics?.on("data", (chunk: Buffer) => {
      this.#diagnostics = (this.#diagnostics + chunk.toString("utf8")).slice(-2000);
    });
    process.input.on("error", () => undefined);
    void process.exited.then(() => {
      this.#alive = false;
      this.#waiting?.reject(new AgentFailure(this.#exitDescription()));
    });
  }

  get isAlive(): boolean {
    return this.#alive;
  }

  exchange(
    request: string,
    fields: readonly RequestField[],
    agentDeadlineMs: number,
    clientDeadlineMs: number,
  ): Promise<AgentReply> {
    if (!this.#alive) return Promise.reject(new AgentFailure("the agent is not running"));
    const id = this.#nextId++;
    const line = encodeRequest(id, agentDeadlineMs, request, fields);
    return new Promise<AgentReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting?.reject(
          new AgentTimeoutError(
            `${request}: the agent gave no reply within ${clientDeadlineMs} ms`,
          ),
        );
      }, clientDeadlineMs);
      const settle = () => {
        clearTimeout(timer);
        this.#waiting = null;
      };
      this.#waiting = {
        id,
        resolve: (reply) => (settle(), resolve(reply)),
        reject: (error) => (settle(), reject(error)),
      };
      this.process.input.write(line);
    });
  }

  async close(): Promise<void> {
    if (!this.#alive) return;
    await this.exchange("goodbye", [], goodbyeTimeoutMs, goodbyeTimeoutMs).catch(() => undefined);
    this.process.input.end();
    const exitedInTime = await Promise.race([
      this.process.exited.then(() => true),
      delay(3_000).then(() => false),
    ]);
    if (!exitedInTime) this.kill();
    await this.process.exited;
  }

  kill(): void {
    if (!this.#alive) return;
    this.#alive = false;
    this.process.terminate();
  }

  #receive(chunk: Buffer): void {
    try {
      for (const reply of this.#parser.push(chunk)) {
        if (reply.id !== this.#waiting?.id) {
          throw new AgentProtocolError(`reply ${reply.id} answers no waiting request`);
        }
        this.#waiting.resolve(reply);
      }
    } catch (error) {
      this.#waiting?.reject(error as Error);
      this.kill();
    }
  }

  #exitDescription(): string {
    return this.process.describeExit?.() ?? `the agent exited${this.#lastDiagnostics()}`;
  }

  #lastDiagnostics(): string {
    const text = this.#diagnostics.trim();
    return text ? `: ${text}` : "";
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms).unref());
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

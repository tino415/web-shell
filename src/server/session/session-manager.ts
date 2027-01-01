import { randomUUID } from "node:crypto";
import type { TargetSummary } from "../../shared/machine";
import { keptOutputLength } from "../../shared/output-limit";
import type {
  BlockId,
  BlockSignal,
  BlockSummary,
  HistoryEntry,
  RequestId,
  ServerMessage,
  SessionId,
  SessionSummary,
  TerminalSize,
} from "../../shared/protocol";
import type { BlockExit, Target } from "../target/target";
import { Block } from "./block";
import type { History } from "./history";
import { Refusal } from "./refusal";

export type SessionEvent =
  | { audience: "everyone"; message: ServerMessage }
  | { audience: "attached"; sessionId: SessionId; message: ServerMessage }
  | {
      audience: "attached";
      sessionId: SessionId;
      message: BlockStartedMessage;
      requester: Requester;
    };

export interface Requester {
  client: object;
  requestId: RequestId;
}

export type BlockOutputMessage = Extract<ServerMessage, { type: "blockOutput" }>;
type BlockStartedMessage = Extract<ServerMessage, { type: "blockStarted" }>;

export interface SessionSnapshot {
  session: SessionSummary;
  blocks: BlockSummary[];
  output: BlockOutputMessage[];
}

export interface SessionManagerOptions {
  targets: Target[];
  history: History;
  now?: () => number;
  newId?: () => string;
  outputCapacity?: number;
  flushIntervalMs?: number;
  maxExitedBlocks?: number;
  closeGraceMs?: number;
}

interface Session {
  summary: SessionSummary;
  target: Target;
  blocks: Map<BlockId, Block>;
}

const closingSignals: readonly BlockSignal[] = ["HUP", "TERM", "KILL"];

export class SessionManager {
  private readonly targets: Map<string, Target>;
  private readonly connecting = new Map<string, Promise<void>>();
  private readonly sessions = new Map<SessionId, Session>();
  private readonly blockSessions = new Map<BlockId, Session>();
  private readonly listeners = new Set<(event: SessionEvent) => void>();
  private readonly history: History;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly outputCapacity: number;
  private readonly flushIntervalMs: number;
  private readonly maxExitedBlocks: number;
  private readonly closeGraceMs: number;

  constructor(options: SessionManagerOptions) {
    this.targets = new Map(options.targets.map((target) => [target.summary().id, target]));
    this.history = options.history;
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? randomUUID;
    this.outputCapacity = options.outputCapacity ?? keptOutputLength;
    this.flushIntervalMs = options.flushIntervalMs ?? 16;
    this.maxExitedBlocks = options.maxExitedBlocks ?? 200;
    this.closeGraceMs = options.closeGraceMs ?? 2000;
    for (const target of options.targets) {
      target.onStatusChange((summary) =>
        this.emit({ audience: "everyone", message: { type: "targetChanged", target: summary } }),
      );
    }
  }

  onEvent(listener: (event: SessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  targetSummaries(): TargetSummary[] {
    return [...this.targets.values()].map((target) => target.summary());
  }

  sessionSummaries(): SessionSummary[] {
    return [...this.sessions.values()].map((session) => ({ ...session.summary }));
  }

  async connectTarget(targetId: string): Promise<TargetSummary> {
    const target = this.targetById(targetId);
    if (target.summary().status === "connected") return target.summary();
    let connecting = this.connecting.get(targetId);
    if (!connecting) {
      connecting = target
        .connect()
        .then(() => undefined)
        .finally(() => this.connecting.delete(targetId));
      this.connecting.set(targetId, connecting);
    }
    await connecting;
    return target.summary();
  }

  async connectedTarget(targetId: string): Promise<Target | undefined> {
    const target = this.targetById(targetId);
    const { kind, status } = target.summary();
    if (status === "connected") return target;
    if (kind === "ssh" && status !== "connecting") return undefined;
    await this.connectTarget(targetId).catch(() => undefined);
    return target.summary().status === "connected" ? target : undefined;
  }

  async createSession(targetId: string): Promise<SessionSummary> {
    const target = this.targetById(targetId);
    await this.connectTarget(targetId);
    const id = this.newId();
    const { cwd } = await target.openSession(id);
    const session: Session = {
      summary: { id, targetId, cwd, createdAt: this.now() },
      target,
      blocks: new Map(),
    };
    this.sessions.set(id, session);
    this.emit({
      audience: "everyone",
      message: { type: "sessionChanged", session: session.summary },
    });
    return { ...session.summary };
  }

  async closeSession(sessionId: SessionId): Promise<void> {
    const session = this.sessionById(sessionId);
    this.sessions.delete(sessionId);
    this.emit({ audience: "everyone", message: { type: "sessionClosed", sessionId } });
    for (const block of session.blocks.values()) {
      if (!block.isRunning) this.blockSessions.delete(block.id);
    }
    this.endRunningBlocks([...session.blocks.values()], closingSignals);
    await session.target.closeSession(sessionId);
  }

  busySessionIds(): SessionId[] {
    return [...this.sessions].filter(([, session]) => programRunsIn(session)).map(([id]) => id);
  }

  snapshot(sessionId: SessionId): SessionSnapshot {
    const session = this.sessionById(sessionId);
    const blocks = [...session.blocks.values()];
    return {
      session: { ...session.summary },
      blocks: blocks.map((block) => block.summary()),
      output: blocks.flatMap((block) =>
        block.bufferedOutput().map((chunk) => ({
          type: "blockOutput" as const,
          blockId: block.id,
          offset: chunk.offset,
          data: chunk.data,
        })),
      ),
    };
  }

  targetWithSession(targetId: string): Target | undefined {
    return [...this.sessions.values()].find(({ summary }) => summary.targetId === targetId)?.target;
  }

  targetOfSession(sessionId: SessionId): Target {
    return this.sessionById(sessionId).target;
  }

  run(sessionId: SessionId, line: string, size: TerminalSize, requester?: Requester): BlockSummary {
    const session = this.sessionById(sessionId);
    const process = session.target.spawnBlock(sessionId, line, size);
    const block: Block = new Block(
      { id: this.newId(), sessionId, line, cwd: session.summary.cwd, startedAt: this.now(), size },
      process,
      { outputCapacity: this.outputCapacity, flushIntervalMs: this.flushIntervalMs, now: this.now },
      {
        output: (chunk) =>
          this.emit({
            audience: "attached",
            sessionId,
            message: { type: "blockOutput", blockId: block.id, ...chunk },
          }),
        exited: (exit) => void this.blockExited(session, block, exit),
      },
    );
    const wasBusy = programRunsIn(session);
    session.blocks.set(block.id, block);
    this.blockSessions.set(block.id, session);
    const summary = block.summary();
    const message = { type: "blockStarted" as const, block: summary };
    this.emit(
      requester
        ? { audience: "attached", sessionId, message, requester }
        : { audience: "attached", sessionId, message },
    );
    if (!wasBusy) this.tellWhichSessionsAreBusy();
    return summary;
  }

  input(blockId: BlockId, data: string): void {
    this.blockById(blockId).write(data);
  }

  resize(blockId: BlockId, size: TerminalSize): void {
    this.blockById(blockId).resize(size);
  }

  signal(blockId: BlockId, signal: BlockSignal): void {
    this.blockById(blockId).signal(signal);
  }

  removeBlock(blockId: BlockId): void {
    const block = this.blockById(blockId);
    if (block.isRunning) throw new Refusal("the block is still running");
    this.forgetBlock(this.blockSessions.get(blockId)!, block);
  }

  async queryHistory(sessionId: SessionId, query: string, limit: number): Promise<HistoryEntry[]> {
    return this.history.query(query, limit, this.sessionById(sessionId).summary.targetId);
  }

  async shutdown(): Promise<void> {
    await Promise.allSettled([...this.targets.values()].map((target) => target.disconnect()));
  }

  private async blockExited(session: Session, block: Block, exit: BlockExit): Promise<void> {
    const summary = block.summary();
    const sessionIsOpen = this.sessions.get(session.summary.id) === session;
    if (sessionIsOpen) {
      this.emit({
        audience: "attached",
        sessionId: session.summary.id,
        message: { type: "blockExited", block: summary },
      });
      if (!programRunsIn(session)) this.tellWhichSessionsAreBusy();
      this.forgetOldestExitedBlocks(session);
    } else {
      this.blockSessions.delete(block.id);
    }
    await Promise.all([
      this.recordHistory(session, summary, exit),
      sessionIsOpen ? this.refreshDirectory(session) : undefined,
    ]);
  }

  private tellWhichSessionsAreBusy(): void {
    this.emit({
      audience: "everyone",
      message: { type: "busySessions", sessionIds: this.busySessionIds() },
    });
  }

  private endRunningBlocks(blocks: Block[], signals: readonly BlockSignal[]): void {
    const running = blocks.filter((block) => block.isRunning);
    const [signal, ...later] = signals;
    if (running.length === 0 || signal === undefined) return;
    for (const block of running) block.signal(signal);
    if (later.length === 0) return;
    setTimeout(() => this.endRunningBlocks(running, later), this.closeGraceMs).unref();
  }

  private async recordHistory(session: Session, block: BlockSummary, exit: BlockExit) {
    try {
      await this.history.append({
        line: block.line,
        cwd: block.cwd,
        targetId: session.summary.targetId,
        ranAt: block.startedAt,
        exitCode: exit.exitCode,
      });
    } catch (error) {
      console.warn("web-shell: could not append to the history:", errorText(error));
    }
  }

  private async refreshDirectory(session: Session): Promise<void> {
    if (session.target.summary().status !== "connected") return;
    let cwd: string;
    try {
      cwd = await session.target.sessionCwd(session.summary.id);
    } catch (error) {
      console.warn("web-shell: could not read the session directory:", errorText(error));
      return;
    }
    if (cwd === session.summary.cwd || !this.sessions.has(session.summary.id)) return;
    session.summary.cwd = cwd;
    this.emit({
      audience: "everyone",
      message: { type: "sessionChanged", session: { ...session.summary } },
    });
  }

  private forgetOldestExitedBlocks(session: Session): void {
    const exited = [...session.blocks.values()].filter((block) => !block.isRunning);
    for (const block of exited.slice(0, Math.max(0, exited.length - this.maxExitedBlocks))) {
      this.forgetBlock(session, block);
    }
  }

  private forgetBlock(session: Session, block: Block): void {
    session.blocks.delete(block.id);
    this.blockSessions.delete(block.id);
    this.emit({
      audience: "attached",
      sessionId: session.summary.id,
      message: { type: "blockRemoved", blockId: block.id },
    });
  }

  private emit(event: SessionEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private targetById(targetId: string): Target {
    const target = this.targets.get(targetId);
    if (!target) throw new Refusal("no such target");
    return target;
  }

  private sessionById(sessionId: SessionId): Session {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Refusal("no such session");
    return session;
  }

  private blockById(blockId: BlockId): Block {
    const block = this.blockSessions.get(blockId)?.blocks.get(blockId);
    if (!block) throw new Refusal("no such block");
    return block;
  }
}

function programRunsIn({ blocks }: Session): boolean {
  return [...blocks.values()].some((block) => block.isRunning);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

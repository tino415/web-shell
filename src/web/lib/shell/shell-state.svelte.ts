import type { CompletionRequest, CompletionResult } from "../../../shared/completion";
import type { DirectoryReading, FileReading, FolderMeasuring } from "../../../shared/files";
import type { TargetSummary } from "../../../shared/machine";
import type {
  BlockId,
  HistoryEntry,
  ServerMessage,
  SessionId,
  SessionSummary,
  TerminalSize,
} from "../../../shared/protocol";
import { BlockStore } from "../blocks/block-store.svelte";
import type { Connection, ConnectionStatus } from "../connection/connection";
import type { OutputRenderer } from "../output/output-renderer";

export interface SessionMemory {
  recall(): SessionId | undefined;
  remember(sessionId: SessionId | undefined): void;
}

export interface ShellStateOptions {
  connection: Connection;
  renderer: OutputRenderer;
  memory: SessionMemory;
  tappedSessionId?: SessionId;
}

const createSessionTimeoutMs = 60_000;
const measureTimeoutMs = 5_000;
const defaultTerminalSize: TerminalSize = { cols: 80, rows: 24 };

export class ShellState {
  status = $state.raw<ConnectionStatus>({ kind: "stopped" });
  serverUnreachable = $state(false);
  targets = $state.raw<TargetSummary[]>([]);
  sessions = $state.raw<SessionSummary[]>([]);
  sessionsAreCurrent = $state(false);
  sessionId = $state<SessionId | undefined>(undefined);
  awaitedSessionId = $state<SessionId | undefined>(undefined);
  notice = $state<string | undefined>(undefined);
  terminalSize = $state.raw<TerminalSize>(defaultTerminalSize);
  startingOn = $state.raw<ReadonlySet<string>>(new Set());
  startFailures = $state.raw<ReadonlyMap<string, string>>(new Map());
  savedLines = $state.raw<string[]>([]);
  composerLine = $state("");
  readonly blocks: BlockStore;
  private busySessionIds: SessionId[] | undefined;
  private readonly connection: Connection;
  readonly memory: SessionMemory;
  private readonly sizesWhenLeft = new Map<SessionId, TerminalSize>();

  constructor(options: ShellStateOptions) {
    this.connection = options.connection;
    this.memory = options.memory;
    this.awaitedSessionId = options.tappedSessionId ?? this.memory.recall();
    this.blocks = new BlockStore(options.renderer);
    this.connection.onStatus((status) => this.statusChanged(status));
    this.connection.onMessage((message) => this.receive(message));
    this.status = this.connection.currentStatus;
  }

  get session(): SessionSummary | undefined {
    return this.sessions.find((session) => session.id === this.sessionId);
  }

  get target(): TargetSummary | undefined {
    const targetId = this.session?.targetId;
    return this.targets.find((target) => target.id === targetId);
  }

  get isConnected(): boolean {
    return this.status.kind === "open";
  }

  get canRun(): boolean {
    return this.isConnected && this.session !== undefined;
  }

  targetOf(session: SessionSummary): TargetSummary | undefined {
    return this.targets.find((target) => target.id === session.targetId);
  }

  async run(line: string): Promise<BlockId | undefined> {
    const sessionId = this.sessionId;
    if (sessionId === undefined) {
      this.tell("No session is open yet.");
      return undefined;
    }
    const started = await this.attempt("Could not run the command", () =>
      this.connection.request({ type: "run", sessionId, line, size: this.terminalSize }),
    );
    return started?.block.id;
  }

  input(blockId: BlockId, data: string): void {
    this.connection.send({ type: "input", blockId, data });
  }

  interrupt(blockId: BlockId): void {
    this.connection.send({ type: "signal", blockId, signal: "INT" });
  }

  resizeBlock(blockId: BlockId, size: TerminalSize): void {
    const block = this.blocks.find(blockId);
    if (block && (!block.isRunning || sameSize(block.summary.size, size))) return;
    this.blocks.resized(blockId, size);
    this.connection.send({ type: "resize", blockId, size });
  }

  setTerminalSize(size: TerminalSize, keepAsTheyAre: ReadonlySet<BlockId>): void {
    if (sameSize(this.terminalSize, size)) return;
    this.terminalSize = size;
    for (const block of this.blocks.running) {
      if (!keepAsTheyAre.has(block.id)) this.resizeBlock(block.id, size);
    }
  }

  async removeBlock(blockId: BlockId): Promise<void> {
    await this.attempt("Could not remove the block", () =>
      this.connection.request({ type: "removeBlock", blockId }),
    );
  }

  async openSession(sessionId: SessionId): Promise<void> {
    if (sessionId === this.sessionId && this.connection.attachedSessionId === sessionId) return;
    if (sessionId !== this.sessionId) this.rememberSizeOfTheSessionLeft();
    this.blocks.clear();
    this.sessionId = sessionId;
    await this.attempt("Could not open the session", () => this.connection.attach(sessionId));
  }

  async newSession(targetId: string): Promise<void> {
    if (await this.startSession(targetId)) return;
    this.tell(sentence("Could not start a session", this.startFailures.get(targetId)));
  }

  async startSession(targetId: string): Promise<boolean> {
    this.startingOn = new Set([...this.startingOn, targetId]);
    this.startFailures = withoutKey(this.startFailures, targetId);
    const waitingFrom = this.waitingPoint();
    try {
      const { session } = await this.connection.request(
        { type: "createSession", targetId },
        createSessionTimeoutMs,
      );
      this.upsertSession(session);
      if (this.hasMovedOnSince(waitingFrom)) this.stayInTheOpenSession(session);
      else await this.openSession(session.id);
      return true;
    } catch (error) {
      this.startFailures = new Map([...this.startFailures, [targetId, errorText(error)]]);
      return false;
    } finally {
      this.startingOn = new Set([...this.startingOn].filter((id) => id !== targetId));
    }
  }

  programRunsIn(sessionId: SessionId): boolean | undefined {
    const isBusy = this.busySessionIds?.includes(sessionId);
    return isBusy || sessionId !== this.sessionId ? isBusy : this.programRunsOnScreen();
  }

  async closeSession(sessionId: SessionId): Promise<void> {
    await this.attempt("Could not close the session", () =>
      this.connection.request({ type: "closeSession", sessionId }),
    );
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    const sessionId = this.requireSession();
    const { result } = await this.connection.request({ type: "complete", sessionId, ...request });
    return result;
  }

  async searchHistory(query: string, limit: number): Promise<HistoryEntry[]> {
    const sessionId = this.requireSession();
    const { entries } = await this.connection.request({ type: "history", sessionId, query, limit });
    return entries;
  }

  async browse(targetId: string, path: string): Promise<DirectoryReading> {
    const { reading } = await this.connection.request({ type: "browse", targetId, path });
    return reading;
  }

  async measureFolder(targetId: string, path: string): Promise<FolderMeasuring> {
    const { measuring } = await this.connection.request(
      { type: "measureFolder", targetId, path },
      measureTimeoutMs,
    );
    return measuring;
  }

  async readFile(targetId: string, path: string): Promise<FileReading> {
    const { reading } = await this.connection.request({ type: "readFile", targetId, path });
    return reading;
  }

  async saveCommand(line: string): Promise<void> {
    await this.attempt("Could not save the command", () =>
      this.connection.request({ type: "saveCommand", line }),
    );
  }

  async forgetCommand(line: string): Promise<void> {
    await this.attempt("Could not remove the saved command", () =>
      this.connection.request({ type: "forgetCommand", line }),
    );
  }

  async logOut(endLogin: () => Promise<void>): Promise<boolean> {
    try {
      await endLogin();
    } catch {
      this.tell("The logout did not reach the server. Try again.");
      return false;
    }
    this.connection.stop();
    return true;
  }

  dismissNotice(): void {
    this.notice = undefined;
  }

  private statusChanged(status: ConnectionStatus): void {
    this.status = status;
    this.sessionsAreCurrent = false;
    if (status.kind === "waiting") this.serverUnreachable = true;
    else if (status.kind !== "connecting") this.serverUnreachable = false;
  }

  private receive(message: ServerMessage): void {
    switch (message.type) {
      case "ready":
        this.targets = message.targets;
        this.sessions = message.sessions;
        this.sessionsAreCurrent = true;
        if (this.connection.attachedSessionId === undefined) this.bringTheSessionBack();
        return;
      case "targetChanged":
        return this.targetChanged(message.target);
      case "sessionCreated":
      case "sessionChanged":
        this.upsertSession(message.session);
        return;
      case "sessionClosed":
        return this.sessionClosed(message.sessionId);
      case "sessionAttached":
        if (message.session.id !== this.sessionId) return;
        this.upsertSession(message.session);
        this.blocks.attached(message.blocks);
        return;
      case "sessionReplayed":
        if (message.sessionId !== this.sessionId) return;
        this.blocks.replayed();
        this.resizeBlocksLeftBehind(message.sessionId);
        return;
      case "blockStarted":
        if (message.block.sessionId === this.sessionId) this.blocks.started(message.block);
        return;
      case "blockOutput":
        this.blocks.output(message.blockId, message);
        return;
      case "blockExited":
        if (message.block.sessionId === this.sessionId) this.blocks.exited(message.block);
        return;
      case "busySessions":
        this.busySessionIds = message.sessionIds;
        return;
      case "savedCommands":
        this.savedLines = message.commands.map((command) => command.line);
        return;
      case "blockRemoved":
        this.blocks.removed(message.blockId);
        return;
    }
  }

  private programRunsOnScreen(): boolean | undefined {
    if (this.blocks.running.length > 0) return true;
    return this.blocks.isListed ? false : undefined;
  }

  private rememberSizeOfTheSessionLeft(): void {
    if (this.sessionId === undefined || this.sizesWhenLeft.has(this.sessionId)) return;
    this.sizesWhenLeft.set(this.sessionId, this.terminalSize);
  }

  private resizeBlocksLeftBehind(sessionId: SessionId): void {
    const sizeWhenLeft = this.sizesWhenLeft.get(sessionId);
    if (sizeWhenLeft === undefined) return;
    this.sizesWhenLeft.delete(sessionId);
    for (const block of this.blocks.running) {
      if (sameSize(block.summary.size, sizeWhenLeft)) this.resizeBlock(block.id, this.terminalSize);
    }
  }

  private targetChanged(target: TargetSummary): void {
    const statusBefore = this.targets.find((known) => known.id === target.id)?.status;
    if (target.status === "connected" && statusBefore !== "connected") {
      this.startFailures = withoutKey(this.startFailures, target.id);
    }
    this.targets = upsert(this.targets, target);
  }

  private bringTheSessionBack(): void {
    const session = this.sessionToBringBack();
    if (session) return void this.openSession(session.id);
    this.awaitedSessionId = undefined;
    this.blocks.clear();
    this.sessionId = undefined;
  }

  private sessionToBringBack(): SessionSummary | undefined {
    if (this.sessionId !== undefined) return this.listed(this.sessionId);
    if (this.awaitedSessionId === undefined) return undefined;
    return this.listed(this.awaitedSessionId) ?? this.listed(this.memory.recall());
  }

  private listed(sessionId: SessionId | undefined): SessionSummary | undefined {
    return this.sessions.find(({ id }) => id === sessionId);
  }

  private sessionClosed(sessionId: SessionId): void {
    this.sessions = this.sessions.filter((session) => session.id !== sessionId);
    this.sizesWhenLeft.delete(sessionId);
    if (sessionId !== this.sessionId) return;
    this.connection.detach();
    this.blocks.clear();
    this.sessionId = undefined;
  }

  private waitingPoint(): WaitingPoint {
    return { sessionId: this.sessionId, line: this.composerLine };
  }

  private hasMovedOnSince(point: WaitingPoint): boolean {
    if (this.sessionId !== point.sessionId) return true;
    return point.sessionId !== undefined && this.composerLine !== point.line;
  }

  private stayInTheOpenSession(created: SessionSummary): void {
    this.tell(readyUnderBuffers(this.targetOf(created)));
    this.takeTheOutputBackFrom(created);
  }

  private takeTheOutputBackFrom({ id }: SessionSummary): void {
    const { sessionId } = this;
    if (sessionId === undefined || sessionId === id) return;
    void this.attempt("Could not open the session", () => this.connection.attach(sessionId));
  }

  private upsertSession(session: SessionSummary): void {
    this.sessions = upsert(this.sessions, session);
  }

  private requireSession(): SessionId {
    if (this.sessionId === undefined || !this.isConnected) throw new Error("not connected");
    return this.sessionId;
  }

  private async attempt<Answer>(
    what: string,
    work: () => Promise<Answer>,
  ): Promise<Answer | undefined> {
    try {
      return await work();
    } catch (error) {
      this.tell(sentence(what, errorText(error)));
      return undefined;
    }
  }

  private tell(notice: string): void {
    this.notice = notice;
  }
}

interface WaitingPoint {
  sessionId: SessionId | undefined;
  line: string;
}

export function readyUnderBuffers(target: TargetSummary | undefined): string {
  return `The session on ${target?.label ?? "the machine"} is ready under Show buffers.`;
}

function upsert<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((known) => known.id === item.id)
    ? items.map((known) => (known.id === item.id ? item : known))
    : [...items, item];
}

function withoutKey<V>(map: ReadonlyMap<string, V>, key: string): ReadonlyMap<string, V> {
  return new Map([...map].filter(([known]) => known !== key));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sentence(what: string, reason = "unknown reason"): string {
  return `${what}: ${reason.replace(/\.$/, "")}.`;
}

function sameSize(a: TerminalSize, b: TerminalSize): boolean {
  return a.cols === b.cols && a.rows === b.rows;
}

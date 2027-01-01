import type { DirectoryReading, FileReading, FolderMeasuring } from "../../shared/files";
import type { MachineFacts, TargetKind, TargetStatus, TargetSummary } from "../../shared/machine";
import type { BlockSignal, HistoryEntry, SessionId, TerminalSize } from "../../shared/protocol";
import type {
  DirectoryMaking,
  ExpectedOnDisk,
  FileStat,
  TextReading,
  TextWriting,
} from "../../shared/text-files";
import type {
  BashCompletionAnswer,
  BlockExit,
  BlockProcess,
  CapturedRun,
  CaptureOptions,
  DirectoryEntry,
  Target,
} from "../target/target";
import type { History } from "./history";

export class FakeBlockProcess implements BlockProcess {
  readonly written: string[] = [];
  readonly sizes: TerminalSize[] = [];
  readonly signals: BlockSignal[] = [];
  private readonly outputListeners: ((data: string) => void)[] = [];
  private readonly exitListeners: ((exit: BlockExit) => void)[] = [];

  constructor(
    readonly sessionId: SessionId,
    readonly line: string,
    readonly size: TerminalSize,
  ) {}

  onOutput(listener: (data: string) => void): void {
    this.outputListeners.push(listener);
  }

  onExit(listener: (exit: BlockExit) => void): void {
    this.exitListeners.push(listener);
  }

  write(data: string): void {
    this.written.push(data);
  }

  resize(size: TerminalSize): void {
    this.sizes.push(size);
  }

  signal(signal: BlockSignal): void {
    this.signals.push(signal);
  }

  print(data: string): void {
    for (const listener of this.outputListeners) listener(data);
  }

  exit(exit: BlockExit = { exitCode: 0, signal: null }): void {
    for (const listener of this.exitListeners) listener(exit);
  }
}

export class FakeTarget implements Target {
  status: TargetStatus = "disconnected";
  cwd = "/home/owner";
  connectCalls = 0;
  disconnectCalls = 0;
  cwdQuestions = 0;
  readonly openedSessions: SessionId[] = [];
  readonly closedSessions: SessionId[] = [];
  readonly blocks: FakeBlockProcess[] = [];
  readonly readings = new Map<string, DirectoryReading>();
  readonly measurings = new Map<string, FolderMeasuring>();
  readonly files = new Map<string, FileReading>();
  readonly texts = new Map<string, string>();
  readonly writes: { path: string; text: string; expected?: ExpectedOnDisk }[] = [];
  readonly captures: CaptureOptions[] = [];
  captured: CapturedRun = { exitCode: 0, stdout: "", timedOut: false };
  readonly directoriesMade: string[] = [];
  private readonly statusListeners = new Set<(summary: TargetSummary) => void>();

  constructor(
    readonly id = "local",
    readonly kind: TargetKind = "local",
  ) {}

  summary(): TargetSummary {
    return { id: this.id, kind: this.kind, label: this.id, status: this.status };
  }

  onStatusChange(listener: (summary: TargetSummary) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  async connect(): Promise<MachineFacts> {
    this.connectCalls++;
    this.changeStatus("connecting");
    await Promise.resolve();
    this.changeStatus("connected");
    return fakeFacts;
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls++;
    this.changeStatus("disconnected");
  }

  changeStatus(status: TargetStatus): void {
    this.status = status;
    for (const listener of this.statusListeners) listener(this.summary());
  }

  async openSession(sessionId: SessionId): Promise<{ cwd: string }> {
    this.openedSessions.push(sessionId);
    return { cwd: this.cwd };
  }

  async closeSession(sessionId: SessionId): Promise<void> {
    this.closedSessions.push(sessionId);
  }

  async sessionCwd(): Promise<string> {
    this.cwdQuestions++;
    return this.cwd;
  }

  spawnBlock(sessionId: SessionId, line: string, size: TerminalSize): FakeBlockProcess {
    const process = new FakeBlockProcess(sessionId, line, size);
    this.blocks.push(process);
    return process;
  }

  lastBlock(): FakeBlockProcess {
    const block = this.blocks.at(-1);
    if (!block) throw new Error("no block was spawned");
    return block;
  }

  async bashComplete(): Promise<BashCompletionAnswer> {
    throw new Error("not faked");
  }

  async listDirectory(): Promise<DirectoryEntry[]> {
    throw new Error("not faked");
  }

  async browseDirectory(path: string): Promise<DirectoryReading> {
    return this.readings.get(path) ?? { opened: false, reason: "missing" };
  }

  async measureFolder(path: string): Promise<FolderMeasuring> {
    return this.measurings.get(path) ?? { measured: false, reason: "missing" };
  }

  async readFile(path: string): Promise<FileReading> {
    return this.files.get(path) ?? { read: false, reason: "missing" };
  }

  async statFile(path: string): Promise<FileStat> {
    const text = this.texts.get(path);
    if (text === undefined) return { done: false, failure: "missing" };
    return { done: true, kind: "file", size: text.length, modifiedMs: 1 };
  }

  async readTextFile(path: string): Promise<TextReading> {
    const text = this.texts.get(path);
    if (text === undefined) return { done: false, failure: "missing" };
    return { done: true, text, modifiedMs: 1 };
  }

  async writeTextFile(path: string, text: string, expected?: ExpectedOnDisk): Promise<TextWriting> {
    this.writes.push({ path, text, ...(expected === undefined ? {} : { expected }) });
    return { done: true, modifiedMs: 2 };
  }

  async makeDirectory(path: string): Promise<DirectoryMaking> {
    this.directoriesMade.push(path);
    return { done: true };
  }

  async capture(options: CaptureOptions): Promise<CapturedRun> {
    this.captures.push(options);
    return this.captured;
  }
}

export class MemoryHistory implements History {
  readonly entries: HistoryEntry[] = [];
  private readonly appendListeners = new Set<() => void>();

  onAppend(listener: () => void): () => void {
    this.appendListeners.add(listener);
    return () => this.appendListeners.delete(listener);
  }

  async append(entry: HistoryEntry): Promise<void> {
    this.entries.push(entry);
    for (const listener of this.appendListeners) listener();
  }

  async newest(limit: number): Promise<HistoryEntry[]> {
    return this.entries.slice(-limit);
  }

  async query(query: string, limit: number, targetId?: string): Promise<HistoryEntry[]> {
    return this.entries
      .filter((entry) => targetId === undefined || entry.targetId === targetId)
      .filter((entry) => entry.line.includes(query))
      .reverse()
      .slice(0, limit);
  }
}

const fakeFacts: MachineFacts = {
  hostname: "fake",
  user: "owner",
  home: "/home/owner",
  osName: "Linux",
  kernel: "6",
  arch: "x86_64",
  bashVersion: "5.2",
  commandNames: [],
  completionSources: { bashCompletion: false, carapace: false, fish: false },
};

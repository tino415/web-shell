import type { DirectoryReading, FileReading, FolderMeasuring } from "../../shared/files";
import type { MachineFacts, TargetSummary } from "../../shared/machine";
import type { BlockSignal, SessionId, TerminalSize } from "../../shared/protocol";
import type {
  DirectoryMaking,
  ExpectedOnDisk,
  FileStat,
  TextReading,
  TextWriting,
} from "../../shared/text-files";

export interface BashCompletionAnswer {
  words: string[];
  completionFunction: string | null;
  filenames: boolean;
  nospace: boolean;
  fallBackToFiles: boolean;
}

export interface DirectoryEntry {
  name: string;
  isDirectory: boolean;
}

export interface CapturedRun {
  exitCode: number;
  stdout: string;
  timedOut: boolean;
}

export interface CaptureOptions {
  argv: string[];
  sessionId?: SessionId;
  cwd?: string;
  timeoutMs: number;
  maxBytes: number;
}

export interface BlockExit {
  exitCode: number | null;
  signal: string | null;
}

export interface BlockProcess {
  onOutput(listener: (data: string) => void): void;
  onExit(listener: (exit: BlockExit) => void): void;
  write(data: string): void;
  resize(size: TerminalSize): void;
  signal(signal: BlockSignal): void;
}

export interface Target {
  summary(): TargetSummary;
  onStatusChange(listener: (summary: TargetSummary) => void): () => void;
  connect(): Promise<MachineFacts>;
  disconnect(): Promise<void>;

  openSession(sessionId: SessionId): Promise<{ cwd: string }>;
  closeSession(sessionId: SessionId): Promise<void>;
  sessionCwd(sessionId: SessionId): Promise<string>;
  spawnBlock(sessionId: SessionId, line: string, size: TerminalSize): BlockProcess;

  bashComplete(sessionId: SessionId, line: string, cursor: number): Promise<BashCompletionAnswer>;
  listDirectory(sessionId: SessionId, path: string): Promise<DirectoryEntry[]>;
  browseDirectory(path: string): Promise<DirectoryReading>;
  measureFolder(path: string): Promise<FolderMeasuring>;
  readFile(path: string): Promise<FileReading>;
  statFile(path: string): Promise<FileStat>;
  readTextFile(path: string): Promise<TextReading>;
  writeTextFile(path: string, text: string, expected?: ExpectedOnDisk): Promise<TextWriting>;
  makeDirectory(path: string): Promise<DirectoryMaking>;
  capture(options: CaptureOptions): Promise<CapturedRun>;
}

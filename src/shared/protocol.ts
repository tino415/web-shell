import type { CompletionRequest, CompletionResult } from "./completion";
import type { DirectoryReading, FileReading, FolderMeasuring } from "./files";
import type { LineRun } from "./line-run";
import type { LinesReading } from "./lines";
import type { TargetSummary } from "./machine";
import type {
  DirectoryMaking,
  ExpectedOnDisk,
  FileStat,
  TextReading,
  TextWriting,
} from "./text-files";

export type { ApiPath, ApiRoutes, FileContent, Machine, WrittenFile } from "./machine-routes";
export type { ExpectedOnDisk } from "./text-files";

export type SessionId = string;
export type BlockId = string;
export type RequestId = string;

export type BlockSignal = "INT" | "TERM" | "KILL" | "HUP" | "QUIT";

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface SessionSummary {
  id: SessionId;
  targetId: string;
  cwd: string;
  createdAt: number;
}

export type BlockState =
  | { status: "running" }
  | { status: "exited"; exitCode: number | null; signal: string | null; endedAt: number };

export interface BlockSummary {
  id: BlockId;
  sessionId: SessionId;
  line: string;
  cwd: string;
  startedAt: number;
  size: TerminalSize;
  state: BlockState;
}

export interface HistoryEntry {
  line: string;
  cwd: string;
  targetId: string;
  ranAt: number;
  exitCode: number | null;
}

export interface SavedCommand {
  line: string;
  savedAt: number;
}

export interface DeviceSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type ClientMessage =
  | { type: "createSession"; requestId: RequestId; targetId: string }
  | { type: "closeSession"; requestId: RequestId; sessionId: SessionId }
  | { type: "attachSession"; requestId: RequestId; sessionId: SessionId }
  | { type: "run"; requestId: RequestId; sessionId: SessionId; line: string; size: TerminalSize }
  | { type: "readLines"; requestId: RequestId; sessionId: SessionId; line: string }
  | { type: "runLine"; requestId: RequestId; targetId: string; path: string; line: string }
  | { type: "input"; blockId: BlockId; data: string }
  | { type: "resize"; blockId: BlockId; size: TerminalSize }
  | { type: "signal"; blockId: BlockId; signal: BlockSignal }
  | { type: "removeBlock"; requestId: RequestId; blockId: BlockId }
  | ({ type: "complete"; requestId: RequestId; sessionId: SessionId } & CompletionRequest)
  | { type: "history"; requestId: RequestId; sessionId: SessionId; query: string; limit: number }
  | { type: "browse"; requestId: RequestId; targetId: string; path: string }
  | { type: "measureFolder"; requestId: RequestId; targetId: string; path: string }
  | { type: "readFile"; requestId: RequestId; targetId: string; path: string }
  | { type: "statFile"; requestId: RequestId; targetId: string; path: string }
  | { type: "readTextFile"; requestId: RequestId; targetId: string; path: string }
  | {
      type: "writeTextFile";
      requestId: RequestId;
      targetId: string;
      path: string;
      text: string;
      expected?: ExpectedOnDisk;
    }
  | { type: "makeDirectory"; requestId: RequestId; targetId: string; path: string }
  | { type: "connectTarget"; requestId: RequestId; targetId: string }
  | { type: "saveCommand"; requestId: RequestId; line: string }
  | { type: "forgetCommand"; requestId: RequestId; line: string }
  | { type: "notificationKey"; requestId: RequestId }
  | {
      type: "turnOnNotifications";
      requestId: RequestId;
      subscription: DeviceSubscription;
      sayHello: boolean;
    }
  | { type: "turnOffNotifications"; requestId: RequestId }
  | { type: "watchSession"; sessionId: SessionId | null };

export type ServerMessage =
  | { type: "ready"; user: string; targets: TargetSummary[]; sessions: SessionSummary[] }
  | { type: "targetChanged"; target: TargetSummary }
  | { type: "sessionCreated"; requestId: RequestId; session: SessionSummary }
  | { type: "sessionChanged"; session: SessionSummary }
  | { type: "sessionClosed"; sessionId: SessionId }
  | { type: "busySessions"; sessionIds: SessionId[] }
  | {
      type: "sessionAttached";
      requestId: RequestId;
      session: SessionSummary;
      blocks: BlockSummary[];
    }
  | { type: "sessionReplayed"; sessionId: SessionId }
  | { type: "blockStarted"; requestId?: RequestId; block: BlockSummary }
  | { type: "blockOutput"; blockId: BlockId; offset: number; data: string }
  | { type: "blockExited"; block: BlockSummary }
  | { type: "blockRemoved"; blockId: BlockId }
  | { type: "linesRead"; requestId: RequestId; reading: LinesReading }
  | { type: "lineRan"; requestId: RequestId; run: LineRun }
  | { type: "completion"; requestId: RequestId; result: CompletionResult }
  | { type: "historyResult"; requestId: RequestId; entries: HistoryEntry[] }
  | { type: "browsed"; requestId: RequestId; reading: DirectoryReading }
  | { type: "folderMeasured"; requestId: RequestId; measuring: FolderMeasuring }
  | { type: "fileRead"; requestId: RequestId; reading: FileReading }
  | { type: "fileStat"; requestId: RequestId; stat: FileStat }
  | { type: "textFileRead"; requestId: RequestId; reading: TextReading }
  | { type: "textFileWritten"; requestId: RequestId; writing: TextWriting }
  | { type: "directoryMade"; requestId: RequestId; making: DirectoryMaking }
  | { type: "savedCommands"; commands: SavedCommand[] }
  | { type: "notificationKey"; requestId: RequestId; key: string }
  | { type: "ok"; requestId: RequestId }
  | { type: "failed"; requestId: RequestId; message: string };

export const websocketPath = "/ws";

import type { DirectoryReading, FileReading, FolderMeasuring } from "../../shared/files";
import type { MachineFacts, TargetSummary } from "../../shared/machine";
import type { DirectoryMaking, FileStat, TextReading, TextWriting } from "../../shared/text-files";
import type {
  BashCompletionAnswer,
  BlockProcess,
  CaptureOptions,
  CapturedRun,
  DirectoryEntry,
  Target,
} from "../target/target";

export const noBashAnswer: BashCompletionAnswer = {
  words: [],
  completionFunction: null,
  filenames: false,
  nospace: false,
  fallBackToFiles: false,
};

export class FakeCompletionTarget implements Target {
  commandNames: string[] = [];
  hasFish = false;
  cwd = "/home/owner";
  directories: Record<string, DirectoryEntry[]> = {};
  bashAnswer: (line: string) => Promise<BashCompletionAnswer> = async () => noBashAnswer;
  captureAnswer: (options: CaptureOptions) => Promise<CapturedRun> = async () => ({
    exitCode: 127,
    stdout: "",
    timedOut: false,
  });
  readonly bashLines: string[] = [];
  readonly captures: CaptureOptions[] = [];
  readonly listed: string[] = [];

  constructor(readonly id = "fake") {}

  summary(): TargetSummary {
    return {
      id: this.id,
      kind: "local",
      label: this.id,
      status: "connected",
      facts: {
        ...facts,
        commandNames: this.commandNames,
        completionSources: { ...facts.completionSources, fish: this.hasFish },
      },
    };
  }

  onStatusChange(): () => void {
    return () => undefined;
  }

  async connect(): Promise<MachineFacts> {
    return facts;
  }

  async disconnect(): Promise<void> {}

  async openSession(): Promise<{ cwd: string }> {
    return { cwd: this.cwd };
  }

  async closeSession(): Promise<void> {}

  async sessionCwd(): Promise<string> {
    return this.cwd;
  }

  spawnBlock(): BlockProcess {
    throw new Error("a completion runs no block");
  }

  bashComplete(_sessionId: string, line: string): Promise<BashCompletionAnswer> {
    this.bashLines.push(line);
    return this.bashAnswer(line);
  }

  async listDirectory(_sessionId: string, path: string): Promise<DirectoryEntry[]> {
    this.listed.push(path);
    return this.directories[path] ?? [];
  }

  async browseDirectory(): Promise<DirectoryReading> {
    throw new Error("not faked");
  }

  async measureFolder(): Promise<FolderMeasuring> {
    throw new Error("not faked");
  }

  async readFile(): Promise<FileReading> {
    throw new Error("not faked");
  }

  async statFile(): Promise<FileStat> {
    throw new Error("not faked");
  }

  async readTextFile(): Promise<TextReading> {
    throw new Error("not faked");
  }

  async writeTextFile(): Promise<TextWriting> {
    throw new Error("not faked");
  }

  async makeDirectory(): Promise<DirectoryMaking> {
    throw new Error("not faked");
  }

  capture(options: CaptureOptions): Promise<CapturedRun> {
    this.captures.push(options);
    return this.captureAnswer(options);
  }
}

export function entries(names: string): DirectoryEntry[] {
  return names
    .split(" ")
    .filter((name) => name !== "")
    .map((name) =>
      name.endsWith("/")
        ? { name: name.slice(0, -1), isDirectory: true }
        : { name, isDirectory: false },
    );
}

const facts: MachineFacts = {
  hostname: "fake",
  user: "owner",
  home: "/home/owner",
  osName: "Linux",
  kernel: "6",
  arch: "x86_64",
  bashVersion: "5.2",
  commandNames: [],
  completionSources: { bashCompletion: true, carapace: false, fish: false },
};

import type {
  BrowsedEntry,
  DirectoryReading,
  FolderMeasuring,
  FileReading,
  UnopenedReason,
} from "../../../shared/files";
import type { BlockEnd } from "../blocks/block-store.svelte";
import { childOf } from "./crumbs";
import type { MachineFacts, TargetSummary } from "../../../shared/machine";
import type { SessionSummary } from "../../../shared/protocol";
import type { ConnectionStatus } from "../connection/connection";
import type { ShellOfFiles } from "./files-content.svelte";

const facts: MachineFacts = {
  hostname: "laptop",
  user: "dev",
  home: "/home/dev",
  osName: "Linux",
  kernel: "6",
  arch: "x86_64",
  bashVersion: "5.2",
  commandNames: [],
  completionSources: { bashCompletion: false, carapace: false, fish: false },
};

export function file(name: string, more: Partial<BrowsedEntry> = {}): BrowsedEntry {
  return { name, kind: "file", isLink: false, size: 5, modifiedAt: null, ...more };
}

export function folder(name: string, more: Partial<BrowsedEntry> = {}): BrowsedEntry {
  return file(name, { kind: "directory", ...more });
}

export class FakeDisk {
  readonly #folders = new Map<string, BrowsedEntry[]>();
  readonly unopened = new Map<string, UnopenedReason>();
  listsAtMost = Infinity;

  holds(path: string, entries: BrowsedEntry[]): void {
    this.#folders.set(path, [...entries]);
  }

  put(path: string, entry: BrowsedEntry): void {
    this.remove(path, entry.name);
    this.#folders.get(path)!.push(entry);
  }

  remove(path: string, name: string): void {
    this.holds(
      path,
      this.#folders.get(path)!.filter((entry) => entry.name !== name),
    );
  }

  move(name: string, from: string, to: string): void {
    const entry = this.#entryAt(childOf(from, name))!;
    this.remove(from, name);
    this.put(to, entry);
  }

  read(path: string): DirectoryReading {
    const reason = this.unopened.get(path);
    if (reason) return { opened: false, reason };
    const entries = this.#folders.get(path);
    if (entries) {
      const shown = entries.slice(0, this.listsAtMost);
      return { opened: true, entries: shown, truncated: shown.length < entries.length };
    }
    const entry = this.#entryAt(path);
    if (!entry) return { opened: false, reason: "missing" };
    if (entry.kind === "directory") return { opened: true, entries: [], truncated: false };
    return { opened: false, reason: "notADirectory" };
  }

  #entryAt(path: string): BrowsedEntry | undefined {
    for (const [folder, entries] of this.#folders) {
      const entry = entries.find(({ name }) => childOf(folder, name) === path);
      if (entry) return entry;
    }
    return undefined;
  }
}

export class FakeShellOnDisk implements ShellOfFiles {
  sessionId = $state<string | undefined>("s1");
  targets = $state.raw<TargetSummary[]>([
    { id: "local", kind: "local", label: "laptop", status: "connected", facts },
  ]);
  sessions = $state.raw<SessionSummary[]>([
    { id: "s1", targetId: "local", cwd: "/home/dev", createdAt: 1 },
  ]);
  startingOn = $state.raw<ReadonlySet<string>>(new Set());
  readonly status: ConnectionStatus = { kind: "open" };
  readonly disk = new FakeDisk();
  readonly lines: string[] = [];
  takesLines = true;
  counts = new Map<string, Promise<FolderMeasuring>>();
  #end = Promise.withResolvers<BlockEnd | "lost">();
  readonly blocks = { endOf: () => this.#end.promise };

  get session(): SessionSummary | undefined {
    return this.sessions.find(({ id }) => id === this.sessionId);
  }

  async openSession(sessionId: string): Promise<void> {
    this.sessionId = sessionId;
  }

  async newSession(targetId: string): Promise<void> {
    const id = `s${this.sessions.length + 1}`;
    this.sessions = [...this.sessions, { id, targetId, cwd: "/home/dev", createdAt: 1 }];
    this.sessionId = id;
  }

  async readFile(): Promise<FileReading> {
    return { read: true, text: "", truncated: false };
  }

  async run(line: string): Promise<string | undefined> {
    this.lines.push(line);
    this.#end = Promise.withResolvers();
    return this.takesLines ? `b${this.lines.length}` : undefined;
  }

  async browse(_targetId: string, path: string): Promise<DirectoryReading> {
    return this.disk.read(path);
  }

  measureFolder(_targetId: string, path: string): Promise<FolderMeasuring> {
    return this.counts.get(path) ?? Promise.withResolvers<FolderMeasuring>().promise;
  }

  exits(exitCode: number): void {
    this.#end.resolve({ status: "exited", exitCode, signal: null, endedAt: 2 });
  }

  isLeft(): void {
    this.sessionId = "s2";
    this.#end.resolve("lost");
  }
}

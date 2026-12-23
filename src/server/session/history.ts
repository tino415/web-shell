import { randomBytes } from "node:crypto";
import { appendFile, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { HistoryEntry } from "../../shared/protocol";

export function historyPath(home: string): string {
  return join(home, "history.jsonl");
}

export interface History {
  append(entry: HistoryEntry): Promise<void>;
  query(query: string, limit: number, targetId?: string): Promise<HistoryEntry[]>;
  newest(limit: number): Promise<HistoryEntry[]>;
  onAppend(listener: () => void): () => void;
}

export interface HistoryFileOptions {
  keptEntries?: number;
}

export class HistoryFile implements History {
  private readonly appendListeners = new Set<() => void>();
  private readonly keptEntries: number;
  private entriesInFile: number | undefined;
  private writes: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly path: string,
    options: HistoryFileOptions = {},
  ) {
    this.keptEntries = options.keptEntries ?? 5_000;
  }

  onAppend(listener: () => void): () => void {
    this.appendListeners.add(listener);
    return () => this.appendListeners.delete(listener);
  }

  async append(entry: HistoryEntry): Promise<void> {
    await this.inTurn(async () => {
      this.entriesInFile ??= (await this.readAll()).length;
      await appendFile(this.path, JSON.stringify(entry) + "\n", { mode: 0o600 });
      this.entriesInFile++;
      if (this.entriesInFile > this.keptEntries * 1.2) await this.keepNewest();
    });
    for (const listener of this.appendListeners) listener();
  }

  async newest(limit: number): Promise<HistoryEntry[]> {
    return (await this.readAll()).slice(-limit);
  }

  async query(query: string, limit: number, targetId?: string): Promise<HistoryEntry[]> {
    const entries = await this.readAll();
    const seenLines = new Set<string>();
    const found: HistoryEntry[] = [];
    for (let index = entries.length - 1; index >= 0 && found.length < limit; index--) {
      const entry = entries[index]!;
      if (targetId !== undefined && entry.targetId !== targetId) continue;
      if (seenLines.has(entry.line) || !entry.line.includes(query)) continue;
      seenLines.add(entry.line);
      found.push(entry);
    }
    return found;
  }

  private async keepNewest(): Promise<void> {
    const kept = (await this.readAll()).slice(-this.keptEntries);
    const temporaryPath = `${this.path}.${randomBytes(6).toString("hex")}.tmp`;
    const text = kept.map((entry) => JSON.stringify(entry) + "\n").join("");
    await writeFile(temporaryPath, text, { mode: 0o600, flag: "wx" });
    await rename(temporaryPath, this.path);
    this.entriesInFile = kept.length;
  }

  private inTurn(write: () => Promise<void>): Promise<void> {
    const done = this.writes.then(write);
    this.writes = done.catch(() => undefined);
    return done;
  }

  private async readAll(): Promise<HistoryEntry[]> {
    const text = await readFile(this.path, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    });
    return text.split("\n").flatMap(parseHistoryLine);
  }
}

function parseHistoryLine(text: string): HistoryEntry[] {
  if (text.trim() === "") return [];
  try {
    const value: unknown = JSON.parse(text);
    return isHistoryEntry(value) ? [value] : [];
  } catch {
    return [];
  }
}

function isHistoryEntry(value: unknown): value is HistoryEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.line === "string" &&
    typeof entry.cwd === "string" &&
    typeof entry.targetId === "string" &&
    typeof entry.ranAt === "number" &&
    (typeof entry.exitCode === "number" || entry.exitCode === null)
  );
}

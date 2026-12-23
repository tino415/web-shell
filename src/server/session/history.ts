import { appendFile, readFile } from "node:fs/promises";
import type { HistoryEntry } from "../../shared/protocol";

export interface History {
  append(entry: HistoryEntry): Promise<void>;
  query(query: string, limit: number): Promise<HistoryEntry[]>;
}

export class HistoryFile implements History {
  constructor(private readonly path: string) {}

  async append(entry: HistoryEntry): Promise<void> {
    await appendFile(this.path, JSON.stringify(entry) + "\n", { mode: 0o600 });
  }

  async query(query: string, limit: number): Promise<HistoryEntry[]> {
    const entries = await this.readAll();
    const seenLines = new Set<string>();
    const found: HistoryEntry[] = [];
    for (let index = entries.length - 1; index >= 0 && found.length < limit; index--) {
      const entry = entries[index]!;
      if (seenLines.has(entry.line) || !entry.line.includes(query)) continue;
      seenLines.add(entry.line);
      found.push(entry);
    }
    return found;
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

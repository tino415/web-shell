import type { HistoryEntry } from "../../../shared/protocol";

export class HistoryWalk {
  #index = -1;

  constructor(
    private readonly lines: readonly string[],
    private readonly draft: string,
  ) {}

  older(): string | null {
    if (this.#index + 1 >= this.lines.length) return null;
    this.#index++;
    return this.lines[this.#index]!;
  }

  newer(): string | null {
    if (this.#index === -1) return null;
    this.#index--;
    return this.#index === -1 ? this.draft : this.lines[this.#index]!;
  }
}

export function distinctLines(entries: readonly HistoryEntry[]): string[] {
  return [...new Set(entries.map((entry) => entry.line).filter((line) => line.trim() !== ""))];
}

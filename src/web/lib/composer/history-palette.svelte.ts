import type { HistoryEntry } from "../../../shared/protocol";
import { distinctLines } from "./history-walk";
import { defaultTiming, LatestRequest, type RequestTiming } from "./latest-request.svelte";

export const paletteLimit = 50;

export class HistoryPalette {
  isOpen = $state(false);
  query = $state("");
  readonly results: LatestRequest<string, HistoryEntry[]>;
  readonly lines = $derived(this.#linesMatchingQuery());

  constructor(
    search: (query: string, limit: number) => Promise<HistoryEntry[]>,
    timing: RequestTiming = defaultTiming,
  ) {
    this.results = new LatestRequest((query) => search(query, paletteLimit), timing);
  }

  open(): void {
    this.isOpen = true;
    this.query = "";
    void this.results.ask("", { now: true });
  }

  search(query: string): void {
    this.query = query;
    void this.results.ask(query);
  }

  close(): void {
    this.isOpen = false;
    this.results.cancel();
  }

  closeAndForget(): void {
    this.close();
    this.query = "";
    this.results.forget();
  }

  #linesMatchingQuery(): string[] {
    const found = this.results.answer?.result ?? [];
    return distinctLines(found).filter((line) => line.includes(this.query));
  }
}

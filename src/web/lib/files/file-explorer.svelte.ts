import type { BrowsedEntry, DirectoryReading, UnopenedReason } from "../../../shared/files";
import {
  defaultTiming,
  LatestRequest,
  type RequestTiming,
} from "../composer/latest-request.svelte";
import { childOf, parentOf } from "./crumbs";
import { byFoldersFirst } from "./entry-format";
import { oneAtATime } from "./one-at-a-time";

export type Listing =
  | { shows: "loading"; slow: boolean }
  | { shows: "failed" }
  | { shows: "unopened"; reason: UnopenedReason }
  | {
      shows: "entries";
      rows: BrowsedEntry[];
      notDrawn: number;
      hidden: number;
      truncated: boolean;
    };

const drawnAtFirst = 300;

export class FileExplorerState {
  path = $state("/");
  showsHidden = $state(false);
  #drawsAll = $state(false);
  readonly #request: LatestRequest<string, DirectoryReading>;
  readonly #listing = $derived.by(() => this.#currentListing());

  constructor(
    browse: (path: string) => Promise<DirectoryReading>,
    timing: RequestTiming = defaultTiming,
  ) {
    this.#request = new LatestRequest(oneAtATime(browse), timing);
  }

  get listing(): Listing {
    return this.#listing;
  }

  show(path: string): void {
    this.path = path;
    this.#drawsAll = false;
    void this.#request.ask(path, { now: true });
  }

  enter(name: string): void {
    this.show(childOf(this.path, name));
  }

  up(): void {
    this.show(parentOf(this.path));
  }

  retry(): void {
    this.show(this.path);
  }

  drawAll(): void {
    this.#drawsAll = true;
  }

  #currentListing(): Listing {
    const { status, answer } = this.#request;
    if (status === "failed") return { shows: "failed" };
    if (status !== "ready" || answer === null) return { shows: "loading", slow: status === "slow" };
    const reading = answer.result;
    if (!reading.opened) return { shows: "unopened", reason: reading.reason };
    const shown = reading.entries
      .filter((entry) => this.showsHidden || !isHidden(entry))
      .sort(byFoldersFirst);
    const rows = this.#drawsAll ? shown : shown.slice(0, drawnAtFirst);
    return {
      shows: "entries",
      rows,
      notDrawn: shown.length - rows.length,
      hidden: reading.entries.length - shown.length,
      truncated: reading.truncated,
    };
  }
}

function isHidden(entry: BrowsedEntry): boolean {
  return entry.name.startsWith(".");
}

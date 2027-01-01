import type { BrowsedEntry, DirectoryReading, UnopenedReason } from "../../../shared/files";
import {
  defaultTiming,
  LatestRequest,
  type RequestTiming,
} from "../composer/latest-request.svelte";
import { childOf, parentOf } from "./crumbs";
import { endingOf, endingsOf, mostFrequent, type Ending } from "./endings";
import { byFoldersFirst } from "./entry-format";
import { oneAtATime, type OneAtATime } from "./one-at-a-time";

export type Listing =
  | { shows: "loading"; slow: boolean }
  | { shows: "failed" }
  | { shows: "unopened"; reason: UnopenedReason }
  | {
      shows: "entries";
      rows: BrowsedEntry[];
      files: BrowsedEntry[];
      notDrawn: number;
      hidden: number;
      received: number;
      truncated: boolean;
    };

type InsteadOfPlainList = "places" | "nameFilter";

const drawnAtFirst = 300;

export class FileExplorerState {
  path = $state("/");
  showsHidden = $state(false);
  nameFilter = $state("");
  ending = $state<string | undefined>();
  #inUse = $state<InsteadOfPlainList | undefined>();
  #drawsAll = $state(false);
  #targetId: string | undefined;
  #turns: OneAtATime<string, DirectoryReading> = oneAtATime(() => {
    throw new Error("no machine is open");
  });
  readonly #request: LatestRequest<string, DirectoryReading>;
  readonly #unhidden = $derived.by(() => this.#unhiddenEntries());
  readonly #endings = $derived(mostFrequent(endingsOf(this.#unhidden, this.ending), this.ending));
  readonly #listing = $derived.by(() => this.#currentListing());

  constructor(
    private readonly browse: (targetId: string, path: string) => Promise<DirectoryReading>,
    timing: RequestTiming = defaultTiming,
    private readonly onWalk: (to: string) => void = () => undefined,
  ) {
    this.#request = new LatestRequest((path) => this.#turns.ask(path), timing);
  }

  get listing(): Listing {
    return this.#listing;
  }

  get entries(): readonly BrowsedEntry[] {
    const { status, answer } = this.#request;
    return status === "ready" && answer?.result.opened ? answer.result.entries : [];
  }

  get endings(): Ending[] {
    return this.#endings;
  }

  get showsPlaces(): boolean {
    return this.#inUse === "places";
  }

  get filtersByName(): boolean {
    return this.#inUse === "nameFilter";
  }

  togglePlaces(): void {
    this.#toggle("places");
  }

  toggleNameFilter(): void {
    this.#toggle("nameFilter");
  }

  showPlainList(): void {
    this.#inUse = undefined;
    this.nameFilter = "";
  }

  async open(targetId: string, path: string): Promise<void> {
    if (targetId !== this.#targetId) {
      this.#targetId = targetId;
      this.#turns = oneAtATime((folder) => this.browse(targetId, folder));
    }
    this.ending = undefined;
    await this.show(path);
  }

  leave(): void {
    this.#turns.dropWaiting();
    this.#request.forget();
  }

  async show(path: string): Promise<void> {
    this.onWalk(path);
    this.path = path;
    this.#drawsAll = false;
    this.showPlainList();
    await this.#request.ask(path, { now: true });
  }

  enter(name: string): void {
    void this.show(childOf(this.path, name));
  }

  up(): void {
    void this.show(parentOf(this.path));
  }

  retry(): void {
    void this.#request.ask(this.path, { now: true });
  }

  async readAgain(): Promise<void> {
    await this.#request.askAgainUnseen(this.path);
  }

  reveal(name: string): void {
    const entry = this.entries.find((each) => each.name === name);
    if (!entry) return;
    if (isHidden(entry)) this.showsHidden = true;
    if (this.showsPlaces || !this.#hasTheName(entry)) this.showPlainList();
    if (!this.#hasTheEnding(entry)) this.ending = undefined;
    const { listing } = this;
    if (listing.shows === "entries" && !listing.rows.includes(entry)) this.drawAll();
  }

  drawAll(): void {
    this.#drawsAll = true;
  }

  #toggle(use: InsteadOfPlainList): void {
    const wasInUse = this.#inUse === use;
    this.showPlainList();
    if (!wasInUse) this.#inUse = use;
  }

  #currentListing(): Listing {
    const { status, answer } = this.#request;
    if (status === "failed") return { shows: "failed" };
    if (status !== "ready" || answer === null) return { shows: "loading", slow: status === "slow" };
    const reading = answer.result;
    if (!reading.opened) return { shows: "unopened", reason: reading.reason };
    const shown = this.#unhidden
      .filter((entry) => this.#hasTheName(entry) && this.#hasTheEnding(entry))
      .sort(byFoldersFirst);
    const rows = this.#drawsAll ? shown : shown.slice(0, drawnAtFirst);
    return {
      shows: "entries",
      rows,
      files: shown.filter((entry) => entry.kind !== "directory"),
      notDrawn: shown.length - rows.length,
      hidden: reading.entries.length - this.#unhidden.length,
      received: reading.entries.length,
      truncated: reading.truncated,
    };
  }

  #unhiddenEntries(): BrowsedEntry[] {
    return this.entries.filter((entry) => this.showsHidden || !isHidden(entry));
  }

  #hasTheName(entry: BrowsedEntry): boolean {
    return entry.name.toLowerCase().includes(this.nameFilter.toLowerCase());
  }

  #hasTheEnding(entry: BrowsedEntry): boolean {
    if (this.ending === undefined || entry.kind === "directory") return true;
    return endingOf(entry.name) === this.ending;
  }
}

function isHidden(entry: BrowsedEntry): boolean {
  return entry.name.startsWith(".");
}

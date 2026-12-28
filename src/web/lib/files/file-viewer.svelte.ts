import type { BrowsedEntry, FileReading, UnreadReason } from "../../../shared/files";
import type { SessionId } from "../../../shared/protocol";
import {
  defaultTiming,
  LatestRequest,
  type RequestTiming,
} from "../composer/latest-request.svelte";
import { childOf } from "./crumbs";
import { oneAtATime, type OneAtATime } from "./one-at-a-time";

export type FileContent =
  | { shows: "loading"; slow: boolean }
  | { shows: "failed" }
  | { shows: "unread"; reason: UnreadReason }
  | { shows: "text"; text: string; truncated: boolean };

export class FileViewerState {
  wraps = $state(true);
  #file = $state.raw<BrowsedEntry | undefined>();
  #folder = $state("/");
  #files = $state.raw<BrowsedEntry[]>([]);
  #sessionId: SessionId | undefined;
  #turns: OneAtATime<string, FileReading> = oneAtATime(() => {
    throw new Error("no session is open");
  });
  readonly #request: LatestRequest<string, FileReading>;
  readonly #content = $derived.by(() => this.#currentContent());

  constructor(
    private readonly readFile: (sessionId: SessionId, path: string) => Promise<FileReading>,
    timing: RequestTiming = defaultTiming,
  ) {
    this.#request = new LatestRequest((path) => this.#turns.ask(path), timing);
  }

  get file(): BrowsedEntry | undefined {
    return this.#file;
  }

  get path(): string {
    return this.#file === undefined ? this.#folder : childOf(this.#folder, this.#file.name);
  }

  get place(): { number: number; of: number } {
    return { number: this.#index + 1, of: this.#files.length };
  }

  get content(): FileContent {
    return this.#content;
  }

  open(sessionId: SessionId, folder: string, files: BrowsedEntry[], file: BrowsedEntry): void {
    if (sessionId !== this.#sessionId) {
      this.#sessionId = sessionId;
      this.#turns = oneAtATime((path) => this.readFile(sessionId, path));
    }
    this.#folder = folder;
    this.#files = files;
    this.#show(file);
  }

  step(by: -1 | 1): void {
    const next = this.#files[this.#index + by];
    if (next !== undefined) this.#show(next);
  }

  retry(): void {
    void this.#request.ask(this.path, { now: true });
  }

  leave(): void {
    this.#file = undefined;
    this.#files = [];
    this.#turns.dropWaiting();
    this.#request.forget();
  }

  get #index(): number {
    return this.#file === undefined ? -1 : this.#files.indexOf(this.#file);
  }

  #show(file: BrowsedEntry): void {
    this.#file = file;
    void this.#request.ask(this.path, { now: true });
  }

  #currentContent(): FileContent {
    const { status, answer } = this.#request;
    if (status === "failed") return { shows: "failed" };
    if (status !== "ready" || answer === null) return { shows: "loading", slow: status === "slow" };
    const reading = answer.result;
    if (!reading.read) return { shows: "unread", reason: reading.reason };
    return { shows: "text", text: reading.text, truncated: reading.truncated };
  }
}

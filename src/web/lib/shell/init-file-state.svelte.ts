import type { LoadFailure } from "../kernel/contract";
import type { FileStatus } from "../diagram";
import type { TextBuffer } from "../text/text-buffer.svelte";

interface FailedLoad {
  failure: LoadFailure;
  source: string;
  cause: "stopped" | "skipped";
}

export class InitFileState {
  path = $state<string>();
  lastFailed = $state.raw<FailedLoad>();
  private loadedSource = $state.raw<string>();

  skipped(source: string, text: string): void {
    this.lastFailed = { failure: { text }, source, cause: "skipped" };
  }

  loadBegins(): void {
    this.lastFailed = undefined;
    this.loadedSource = undefined;
  }

  loadEnded(source: string, failure: LoadFailure | undefined): void {
    this.lastFailed = failure && { failure, source, cause: "stopped" };
    this.loadedSource = failure ? undefined : source;
  }

  hasLoaded(source: string): boolean {
    return this.loadedSource === source;
  }
}

export interface InitFileActs {
  load(): Promise<void>;
  showWhereItStopped(): void;
}

export function initFileStatus(
  state: InitFileState,
  text: TextBuffer,
  isLoading: boolean,
  { load, showWhereItStopped }: InitFileActs,
): FileStatus {
  const source = sourceOf(text);
  const isOnDisk = text.modifiedMs !== undefined;
  const { lastFailed } = state;
  if (isLoading) return { words: "Loading…", tone: "plain" };
  if (!isOnDisk && isBlank(text)) return { words: "No init file yet", tone: "plain" };
  if (text.modified || !isOnDisk)
    return {
      words: "Not saved · not loaded",
      tone: "plain",
      button: { label: "Save and load", run: load },
    };
  if (lastFailed?.source === source)
    return lastFailed.cause === "skipped"
      ? {
          words: "Skipped at start: it did not finish",
          tone: "bad",
          button: { label: "Load", run: load },
        }
      : {
          words: wordsOfTheFault(lastFailed.failure),
          tone: "bad",
          button: { label: "Load again", run: load },
          reveal: showWhereItStopped,
        };
  if (state.hasLoaded(source)) return { words: "Loaded · runs at every start", tone: "good" };
  return { words: "Saved · not loaded", tone: "plain", button: { label: "Load", run: load } };
}

export function isBlank(text: TextBuffer): boolean {
  return sourceOf(text).trim() === "";
}

function sourceOf(text: TextBuffer): string {
  void text.version;
  return text.fileText();
}

function wordsOfTheFault({ text, line }: LoadFailure): string {
  const message = text.replace(/^init\.lisp(:\d+)?: /, "");
  return line === undefined ? `Stopped: ${message}` : `Stopped at line ${line}: ${message}`;
}

import type { Editor, SavedSession, SessionStore } from "../kernel";
import type { SavedText } from "../text/text-kind";

const key = "web-shell.buffers";

type SavedBuffer = SavedSession["buffers"][number];

export interface UnsavedText {
  name: string;
  path: string | undefined;
}

export class SavedBuffers implements SessionStore {
  #state: "unread" | "kept" | "dropped" = "unread";
  #staysPut = false;
  #loaded: SavedSession | undefined;
  #loadedHere = new Set<string>();
  #savedHere = new Set<string>();

  constructor(private readonly storage: Storage = localStorage) {}

  load(): SavedSession | undefined {
    this.#state = "kept";
    this.#loaded = this.#stored();
    this.#loadedHere = identitiesOf(this.#loaded);
    if (this.#staysPut) this.stayOnWhatIsShown();
    return this.#loaded;
  }

  save(session: SavedSession): void {
    if (this.#state !== "kept") return;
    this.storage.setItem(key, JSON.stringify(withDrafts(session, this.#draftsOfOtherTabs())));
    this.#savedHere = identitiesOf(session);
  }

  // The editor reads which buffer to show only once all of them are back.
  stayOnWhatIsShown(): void {
    this.#staysPut = true;
    if (this.#loaded) this.#loaded.current = -1;
  }

  hasBuffers(): boolean {
    return (this.#stored()?.buffers.length ?? 0) > 0;
  }

  bringOneOnScreen(): boolean {
    const session = this.#stored();
    return !this.#staysPut && session?.buffers[session.current] !== undefined;
  }

  unsaved(): UnsavedText[] {
    return this.#drafts().map((draft) => {
      const { name, path } = textOf(draft);
      return { name: name ?? path ?? draft.kind, path };
    });
  }

  drop(): void {
    this.#state = "dropped";
    this.storage.removeItem(key);
  }

  followLogOutInAnotherTab(): () => void {
    const follow = (event: StorageEvent) => {
      if (event.key === key && event.newValue === null) this.#state = "dropped";
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }

  #draftsOfOtherTabs(): SavedBuffer[] {
    return this.#drafts().filter((draft) => {
      const identity = identityOf(draft);
      return !this.#loadedHere.has(identity) && !this.#savedHere.has(identity);
    });
  }

  #drafts(): SavedBuffer[] {
    return (this.#stored()?.buffers ?? []).filter(isDraft);
  }

  #stored(): SavedSession | undefined {
    return parseSession(this.storage.getItem(key));
  }
}

function withDrafts({ buffers, current }: SavedSession, drafts: SavedBuffer[]): SavedSession {
  const merged = buffers.map((buffer) => (isDraft(buffer) ? buffer : draftFor(buffer, drafts)));
  return { buffers: [...merged, ...drafts.filter((draft) => !merged.includes(draft))], current };
}

function draftFor(clean: SavedBuffer, drafts: readonly SavedBuffer[]): SavedBuffer {
  const { path } = textOf(clean);
  if (path === undefined) return clean;
  return drafts.find((draft) => textOf(draft).path === path) ?? clean;
}

function isDraft(buffer: SavedBuffer): boolean {
  const { path, text } = textOf(buffer);
  return text !== undefined && (path !== undefined || text !== "");
}

function identitiesOf(session: SavedSession | undefined): Set<string> {
  return new Set(session?.buffers.map(identityOf));
}

function identityOf(buffer: SavedBuffer): string {
  const { path, text } = textOf(buffer);
  return JSON.stringify([path, text]);
}

function textOf({ saved }: SavedBuffer): Partial<SavedText> {
  return (saved ?? {}) as Partial<SavedText>;
}

export function keepBuffersWhenPageLeaves(keptBy: Pick<Editor, "keepSession">): () => void {
  const keep = () => keptBy.keepSession();
  const keepWhenHidden = () => {
    if (document.visibilityState === "hidden") keep();
  };
  window.addEventListener("pagehide", keep);
  document.addEventListener("visibilitychange", keepWhenHidden);
  return () => {
    window.removeEventListener("pagehide", keep);
    document.removeEventListener("visibilitychange", keepWhenHidden);
  };
}

function parseSession(text: string | null): SavedSession | undefined {
  if (!text) return undefined;
  try {
    const session = JSON.parse(text) as SavedSession;
    return Array.isArray(session.buffers) && typeof session.current === "number"
      ? session
      : undefined;
  } catch {
    return undefined;
  }
}

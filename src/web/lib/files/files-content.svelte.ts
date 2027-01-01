import type { BrowsedEntry } from "../../../shared/files";
import type { BlockId } from "../../../shared/protocol";
import { pathOnOneOf } from "../machine/machine-path";
import { oldestFirst } from "../shell/session-names";
import type { ShellState } from "../shell/shell-state.svelte";
import { whyNotHere } from "./carrying";
import type { ArrivedEntries } from "./change-outcome";
import { childOf } from "./crumbs";
import { byFoldersFirst } from "./entry-format";
import {
  EntryChange,
  type EndedChange,
  type FilesInEditor,
  type FolderOfChange,
  type ShellOfChanges,
} from "./entry-change.svelte";
import { FileExplorerState } from "./file-explorer.svelte";
import { FileViewerState } from "./file-viewer.svelte";
import type { ThisFolder } from "./files-to-manage";
import { placesOf, type Place } from "./places";
import { recallFolders, rememberFolder } from "./recent-folders";
import type { MarkedEntries } from "./several-entries";
import { changesNeedAShell, isStillRunning } from "./several-sentences";
import { whyUnchangeable, type InUseOnMachine } from "./unchangeable";
import type { Carrying } from "./what-happened";

export type ShellOfFiles = ShellOfChanges &
  Pick<
    ShellState,
    | "targets"
    | "session"
    | "sessions"
    | "status"
    | "startingOn"
    | "readFile"
    | "openSession"
    | "newSession"
  >;

export interface PartsOfFiles {
  shell: ShellOfFiles;
  filesInEditor: FilesInEditor;
  openInEditor(path: string, isStillWanted: () => boolean): Promise<boolean>;
  showBlock(blockId: BlockId): void;
  onChanged(): void;
}

export interface BufferOfFiles {
  followsTo(folder: string): void;
  isKilled(): boolean;
  isOnScreen(): boolean;
  tellInTheMessageLine(says: string): void;
}

export interface Carried {
  does: Carrying;
  marked: MarkedEntries;
}

interface Said {
  words: string;
  isWhyNot: boolean;
}

type Marks = ReadonlyMap<string, BrowsedEntry>;

const nothingSaid: Said = { words: "", isWhyNot: false };
const noMarks: Marks = new Map();

export class FilesContent {
  readonly explorer: FileExplorerState;
  readonly viewer: FileViewerState;
  readonly change: EntryChange;
  #marked = $state.raw<Marks>(noMarks);
  #carried = $state.raw<Carried | undefined>();
  #said = $state.raw<Said>(nothingSaid);
  #arrived = $state.raw<readonly string[]>([]);
  #opening = $state.raw<BrowsedEntry | undefined>();
  #walks = 0;
  readonly #machine = $derived.by(() =>
    this.parts.shell.targets.find(({ id }) => id === this.targetId),
  );
  readonly #marks = $derived.by(() => this.#marksInTheList());

  constructor(
    readonly targetId: string,
    private readonly parts: PartsOfFiles,
    private readonly buffer: BufferOfFiles,
  ) {
    const { shell } = parts;
    this.explorer = new FileExplorerState(
      (target, path) => shell.browse(target, path),
      undefined,
      (to) => this.#walk(to),
    );
    this.viewer = new FileViewerState((target, path) => shell.readFile(target, path));
    this.change = new EntryChange(
      shell,
      parts.filesInEditor,
      (ended) => this.#showWhatChanged(ended),
      ({ folder, names }) => void this.#showMarked(folder, names),
    );
  }

  get state(): "browsing" | "marking" | "carrying" {
    if (this.#carried) return "carrying";
    return this.canChange && this.#marks.size > 0 ? "marking" : "browsing";
  }

  get canChange(): boolean {
    return this.#session !== undefined;
  }

  get home(): string | undefined {
    return this.#machine?.facts?.home;
  }

  get marks(): readonly string[] {
    return [...this.#marks.keys()];
  }

  get carried(): Carried | undefined {
    return this.#carried;
  }

  get opening(): BrowsedEntry | undefined {
    return this.#opening;
  }

  get isHeld(): boolean {
    return (
      this.change.isRunning || this.change.panel !== undefined || this.viewer.file !== undefined
    );
  }

  get blockGoingOn(): BlockId | undefined {
    return this.change.panel === undefined ? this.change.running?.blockId : undefined;
  }

  get canShowTheBlock(): boolean {
    return this.parts.shell.sessions.some(({ id }) => id === this.change.ranIn);
  }

  get said(): Said {
    const { running } = this.change;
    if (running && this.change.panel === undefined)
      return { words: isStillRunning(running.doing, running.names), isWhyNot: false };
    if (this.#carried) return { words: this.#whyNotHere ?? "", isWhyNot: true };
    if (!this.canChange) return { words: this.#needsAShell, isWhyNot: false };
    return this.#said;
  }

  get canPutHere(): boolean {
    const isListed = this.explorer.listing.shows === "entries" && !this.explorer.showsPlaces;
    return isListed && this.#carried !== undefined && this.#whyNotHere === undefined;
  }

  get places(): Place[] {
    return placesOf({
      sessionDirectory: this.#session?.cwd,
      home: this.home,
      visited: recallFolders(this.targetId),
    });
  }

  get isStartingAShell(): boolean {
    return this.parts.shell.startingOn.has(this.targetId);
  }

  async open({ path, showsHidden, marked }: Omit<ThisFolder, "show" | "targetId">): Promise<void> {
    this.change.putAway();
    this.viewer.leave();
    this.#carried = undefined;
    if (showsHidden !== undefined) this.explorer.showsHidden = showsHidden;
    const opened = this.explorer.open(this.targetId, path);
    await this.#markOnceShown(opened, marked === undefined ? [] : [marked]);
  }

  leave(): void {
    this.#rememberTheFolder();
    this.explorer.leave();
    this.viewer.leave();
  }

  async refresh(): Promise<void> {
    if (this.explorer.listing.shows !== "entries") return this.explorer.retry();
    this.#said = nothingSaid;
    await this.#readAgain();
  }

  async comeBack(): Promise<void> {
    if (this.explorer.listing.shows === "entries" && !this.isHeld) await this.#readAgain();
  }

  isMarked(entry: BrowsedEntry): boolean {
    return this.#marks.has(entry.name);
  }

  hasArrived(entry: BrowsedEntry): boolean {
    return this.#arrived.includes(entry.name);
  }

  isSetAside(entry: BrowsedEntry): boolean {
    if (!this.#carried) return false;
    const { folder, entries } = this.#carried.marked;
    const isCarried =
      folder === this.explorer.path && entries.some(({ name }) => name === entry.name);
    return entry.kind !== "directory" || isCarried;
  }

  whyUnchangeable(entry: BrowsedEntry): string | undefined {
    return whyUnchangeable(childOf(this.explorer.path, entry.name), this.#inUse());
  }

  tap(entry: BrowsedEntry): void {
    if (this.state === "marking") this.toggle(entry);
    else if (this.isSetAside(entry)) return;
    else if (entry.kind === "directory") this.explorer.enter(entry.name);
    else void this.#openFile(entry);
  }

  toggle(entry: BrowsedEntry): void {
    const whyNot = this.whyUnchangeable(entry);
    this.#arrived = [];
    this.#said = whyNot === undefined ? nothingSaid : { words: whyNot, isWhyNot: true };
    if (whyNot !== undefined) return;
    const marked = new Map(this.#marks);
    if (!marked.delete(entry.name)) marked.set(entry.name, entry);
    this.#marked = marked;
  }

  markAll(): void {
    this.explorer.drawAll();
    const { listing } = this.explorer;
    if (listing.shows !== "entries") return;
    this.#mark([...this.#marks.values(), ...listing.rows]);
  }

  clearMarks(): void {
    this.#marked = noMarks;
    this.#said = nothingSaid;
  }

  carry(does: Carrying): void {
    const marked = this.#markedEntries();
    if (!marked || this.isHeld) return;
    this.clearMarks();
    this.explorer.showPlainList();
    this.explorer.ending = undefined;
    this.#carried = { does, marked };
  }

  async putBack(): Promise<void> {
    if (!this.#carried || this.isHeld) return;
    const { folder, entries } = this.#carried.marked;
    this.#carried = undefined;
    const shown = this.#goBackTo(folder);
    const walks = this.#walks;
    this.#mark(entries);
    await shown;
    if (this.#walks === walks) this.#reveal(entries.map(({ name }) => name));
  }

  async #goBackTo(folder: string): Promise<void> {
    if (this.explorer.path === folder) this.explorer.showPlainList();
    else await this.explorer.show(folder);
  }

  async putHere(): Promise<void> {
    const session = this.#session;
    if (!this.#carried || !session || !this.canPutHere || this.isHeld) return;
    const { does, marked } = this.#carried;
    const { path, showsHidden } = this.explorer;
    const entries = { ...marked, sessionId: session.id };
    const into = { path, showsHidden };
    if (does === "move") await this.change.moveInto(entries, into);
    else await this.change.copyInto(entries, into);
  }

  backToTheFolder(): void {
    const { file } = this.viewer;
    this.viewer.leave();
    if (!file) return;
    this.#reveal([file.name]);
    this.#arrived = [file.name];
  }

  askForANewName(): void {
    const only = this.#onlyMarked();
    if (!only) return;
    this.change.askAbout(only.folder, only.entry, this.whyUnchangeable(only.entry));
    this.change.askForANewName();
  }

  askWhetherToDelete(): void {
    const marked = this.#markedEntries();
    if (!marked) return;
    const only = this.#onlyMarked();
    if (!only) return this.change.askWhetherToDeleteSeveral(marked);
    this.change.askAbout(only.folder, only.entry, this.whyUnchangeable(only.entry));
    this.change.askWhetherToDelete(marked);
  }

  askForAFolderName(): void {
    const folder = this.#folderToChange();
    if (!folder) return;
    this.#arrived = [];
    this.change.askForAFolderName(folder);
  }

  async showBlock(blockId: BlockId): Promise<void> {
    const { shell, showBlock } = this.parts;
    const { ranIn } = this.change;
    this.change.putAway();
    if (ranIn !== undefined && ranIn !== shell.sessionId) await shell.openSession(ranIn);
    showBlock(blockId);
  }

  useAShellWhenNoneIsInUse(): void {
    const { sessionId, sessions } = this.parts.shell;
    if (sessionId !== undefined || this.isStartingAShell) return;
    const newest = oldestFirst(sessions.filter(({ targetId }) => targetId === this.targetId)).at(
      -1,
    );
    if (newest) void this.parts.shell.openSession(newest.id);
  }

  startAShell(): void {
    void this.parts.shell.newSession(this.targetId);
  }

  get #session() {
    const { session } = this.parts.shell;
    return session?.targetId === this.targetId ? session : undefined;
  }

  get #needsAShell(): string {
    return changesNeedAShell(this.#machine?.label ?? "this machine");
  }

  get #whyNotHere(): string | undefined {
    if (!this.#carried) return undefined;
    if (!this.canChange) return this.#needsAShell;
    const { path, showsHidden, entries, listing } = this.explorer;
    const isUnread = listing.shows === "failed" || listing.shows === "unopened";
    const { folder, entries: carried } = this.#carried.marked;
    return whyNotHere(
      { folder, names: carried.map(({ name }) => name) },
      { path, showsHidden, entries: isUnread ? "unread" : entries },
    );
  }

  #walk(to: string): void {
    this.#walks += 1;
    this.#rememberTheFolder();
    this.#marked = noMarks;
    this.#arrived = [];
    this.#said = nothingSaid;
    this.buffer.followsTo(to);
  }

  #rememberTheFolder(): void {
    const isOpened = this.explorer.listing.shows === "entries";
    if (!isOpened || this.parts.shell.status.kind === "loggedOut") return;
    rememberFolder(this.targetId, this.explorer.path);
  }

  async #openFile(entry: BrowsedEntry): Promise<void> {
    const { listing, path: folder } = this.explorer;
    if (listing.shows !== "entries" || entry === this.#opening) return;
    this.#rememberTheFolder();
    this.#opening = entry;
    const isStillWanted = () =>
      this.#opening === entry && this.explorer.path === folder && this.buffer.isOnScreen();
    const isEdited =
      entry.kind === "file" &&
      (await this.#openInEditor(childOf(folder, entry.name), isStillWanted));
    if (!isEdited && isStillWanted()) this.viewer.open(this.targetId, folder, listing.files, entry);
    if (this.#opening === entry) this.#opening = undefined;
  }

  async #openInEditor(path: string, isStillWanted: () => boolean): Promise<boolean> {
    const named = pathOnOneOf(this.parts.shell.targets, this.targetId, path);
    return named !== undefined && this.parts.openInEditor(named, isStillWanted);
  }

  async #showWhatChanged({ folder, says, changedName, arrived }: EndedChange): Promise<void> {
    this.parts.onChanged();
    if (!this.buffer.isOnScreen()) this.buffer.tellInTheMessageLine(says);
    if (this.buffer.isKilled()) return;
    if (arrived) this.#carried = undefined;
    const isShown = () => this.explorer.path === folder.path;
    if (!isShown()) return;
    await this.#readAgain();
    if (!isShown()) return;
    const names = changedName === undefined ? (arrived?.names ?? []) : [changedName];
    if (this.change.panel !== undefined) this.#reveal(names);
    this.#arrived = names;
    this.#said = { words: says, isWhyNot: false };
  }

  async #showMarked(folder: string, names: ArrivedEntries["names"]): Promise<void> {
    const isShown = this.explorer.path === folder && this.explorer.listing.shows === "entries";
    await this.#markOnceShown(isShown ? this.#readAgain() : this.explorer.show(folder), names);
  }

  async #markOnceShown(shown: Promise<void>, names: readonly string[]): Promise<void> {
    const walks = this.#walks;
    await shown;
    if (this.#walks !== walks || names.length === 0) return;
    this.#reveal(names);
    this.#mark(this.explorer.entries.filter(({ name }) => names.includes(name)));
  }

  async #readAgain(): Promise<void> {
    await this.explorer.readAgain();
    if (this.explorer.listing.shows !== "entries") return;
    this.#marked = this.#marks;
    this.#reveal(this.marks);
  }

  #reveal(names: readonly string[]): void {
    for (const name of names) this.explorer.reveal(name);
  }

  #mark(entries: readonly BrowsedEntry[]): void {
    const changeable = entries.filter((entry) => this.whyUnchangeable(entry) === undefined);
    this.#marked = new Map(changeable.map((entry) => [entry.name, entry]));
  }

  #marksInTheList(): Marks {
    const { entries, listing } = this.explorer;
    if (listing.shows === "loading") return this.#marked;
    const stillThere = entries.filter((entry) => {
      const marked = this.#marked.get(entry.name);
      return marked && marked.kind === entry.kind && marked.isLink === entry.isLink;
    });
    return new Map(stillThere.map((entry) => [entry.name, entry]));
  }

  #markedEntries(): MarkedEntries | undefined {
    const session = this.#session;
    if (!session || this.#marks.size === 0) return undefined;
    return {
      targetId: this.targetId,
      sessionId: session.id,
      folder: this.explorer.path,
      entries: [...this.#marks.values()].sort(byFoldersFirst),
      inUse: () => this.#inUse(),
    };
  }

  #onlyMarked(): { folder: FolderOfChange; entry: BrowsedEntry } | undefined {
    const folder = this.#folderToChange();
    const [entry, another] = this.#marks.values();
    return folder && entry && !another ? { folder, entry } : undefined;
  }

  #folderToChange(): FolderOfChange | undefined {
    const session = this.#session;
    if (!session) return undefined;
    const { path, entries, showsHidden } = this.explorer;
    return { targetId: this.targetId, sessionId: session.id, path, entries, showsHidden };
  }

  #inUse(): InUseOnMachine {
    const shellDirectories = this.parts.shell.sessions
      .filter(({ targetId }) => targetId === this.targetId)
      .map(({ cwd }) => cwd);
    return { home: this.home, shellDirectories };
  }
}

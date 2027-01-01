import type { BrowsedEntry, DirectoryReading, FolderMeasuring } from "../../../shared/files";
import type { BlockId, SessionId } from "../../../shared/protocol";
import type { BlockEnd } from "../blocks/block-store.svelte";
import type { OpenFile, WhereNow } from "../text/file-commands";
import {
  couldNotBeRead,
  folderIsStillHere,
  isBeingSaved,
  isGone,
  isStillHere,
  lineNotTaken,
  shellWasLeft,
  wasNotMade,
  wasNotRenamed,
  wasTakenMeanwhile,
  type Failure,
} from "./change-failures";
import { deleteLine, isRealFolder, newFolderLine, renameLine } from "./change-lines";
import { childOf } from "./crumbs";
import {
  alreadyHere,
  checkName,
  nameInAField,
  openWithUnsavedText,
  type FolderToNameIn,
  type NameCheck,
} from "./new-name";

export interface ShellOfChanges {
  readonly sessionId: SessionId | undefined;
  readonly blocks: { endOf(blockId: BlockId): Promise<BlockEnd | "lost"> };
  browse(targetId: string, path: string): Promise<DirectoryReading>;
  measureFolder(targetId: string, path: string): Promise<FolderMeasuring>;
  run(line: string): Promise<BlockId | undefined>;
}

export interface FilesInEditor {
  openAt(targetId: string, path: string): Promise<OpenFile[]>;
  whileChanging(
    targetId: string,
    paths: readonly string[],
    change: () => Promise<WhereNow>,
  ): Promise<void>;
}

export interface FolderOfChange extends FolderToNameIn {
  targetId: string;
  sessionId: SessionId;
  path: string;
}

export interface EndedChange {
  folder: FolderOfChange;
  says: string;
  changedName?: string;
}

export type ChangePanel = ActionsPanel | NamePanel | QuestionPanel | RunningPanel | FailedPanel;

interface ActionsPanel {
  shows: "actions";
  folder: FolderOfChange;
  entry: BrowsedEntry;
  whyNot: string | undefined;
}

interface NamePanel {
  shows: "name";
  folder: FolderOfChange;
  renames: BrowsedEntry | undefined;
}

interface QuestionPanel {
  shows: "question";
  folder: FolderOfChange;
  entry: BrowsedEntry;
  path: string;
  holds: FolderMeasuring | "counting" | undefined;
  open: OpenFile[] | undefined;
}

interface RunningPanel {
  shows: "running";
  doing: "Making" | "Renaming" | "Deleting";
  name: string;
  isSlow: boolean;
  blockId: BlockId | undefined;
}

interface FailedPanel extends Failure {
  shows: "failed";
  blockId: BlockId | undefined;
}

type LineEnd = BlockEnd | "lost" | "notTaken";
type Outcome = WorkedOutcome | FailedOutcome;

interface WorkedOutcome {
  worked: true;
  says: string;
  changedName?: string;
  whereNow?: WhereNow;
}

type FailedOutcome = { worked: false; whereNow?: WhereNow } & Failure;

interface Change {
  folder: FolderOfChange;
  doing: RunningPanel["doing"];
  name: string;
  path: string;
  line: string;
  outcomeOf(end: LineEnd): Promise<Outcome>;
}

interface ChangedDisk {
  end: LineEnd;
  outcome: Outcome;
}

const offersTheBlockAfterMs = 2000;

export class EntryChange {
  typed = $state("");
  #panel = $state.raw<ChangePanel | undefined>();
  #isPutAway = $state(false);
  #lookingFor = $state.raw<ChangePanel | undefined>();
  #refusal = $state.raw<{ name: string; why: string } | undefined>();

  constructor(
    private readonly shell: ShellOfChanges,
    private readonly files: FilesInEditor,
    private readonly onEnded: (ended: EndedChange) => Promise<void>,
  ) {}

  get panel(): ChangePanel | undefined {
    return this.#isPutAway ? undefined : this.#panel;
  }

  get isLooking(): boolean {
    return this.#lookingFor !== undefined && this.#lookingFor === this.#panel;
  }

  get nameCheck(): NameCheck {
    if (this.#panel?.shows !== "name") return { usable: false, name: "" };
    const { folder, renames } = this.#panel;
    const check = checkName(this.typed, folder, renames?.name);
    const refusal = this.#refusal;
    return refusal?.name === check.name ? { usable: false, ...refusal } : check;
  }

  get isQuestionComplete(): boolean {
    const panel = this.#panel;
    return panel?.shows === "question" && panel.holds !== "counting" && panel.open !== undefined;
  }

  askForAFolderName(folder: FolderOfChange): void {
    this.#open({ shows: "name", folder, renames: undefined });
  }

  askAbout(folder: FolderOfChange, entry: BrowsedEntry, whyNot: string | undefined): void {
    this.#open({ shows: "actions", folder, entry, whyNot });
  }

  askForANewName(): void {
    if (this.#panel?.shows !== "actions" || this.#panel.whyNot !== undefined) return;
    const { folder, entry } = this.#panel;
    this.#open({ shows: "name", folder, renames: entry }, nameInAField(entry.name));
  }

  askWhetherToDelete(): void {
    if (this.#panel?.shows !== "actions" || this.#panel.whyNot !== undefined) return;
    const { folder, entry } = this.#panel;
    const path = childOf(folder.path, entry.name);
    const holds = isRealFolder(entry) ? "counting" : undefined;
    this.#open({ shows: "question", folder, entry, path, holds, open: undefined });
    void this.#countWhatGoes(folder, path, holds);
    void this.#findOpenFiles(folder, path);
  }

  putAway(): void {
    if (this.#panel?.shows === "running") this.#isPutAway = true;
    else this.#panel = undefined;
  }

  async submitName(): Promise<void> {
    const [asked, { usable, name }] = [this.#panel, this.nameCheck];
    if (asked?.shows !== "name" || !usable || this.isLooking) return;
    if (!(await this.#isFree(asked, name))) return;
    if (asked.renames) await this.#rename(asked.folder, asked.renames.name, name);
    else await this.#makeFolder(asked.folder, name);
  }

  async confirmDelete(): Promise<void> {
    const asked = this.#panel;
    if (asked?.shows !== "question" || !this.isQuestionComplete || this.isLooking) return;
    if (await this.#isNoneBeingSaved(asked)) await this.#delete(asked);
  }

  async #makeFolder(folder: FolderOfChange, name: string): Promise<void> {
    const path = childOf(folder.path, name);
    await this.#run({
      folder,
      doing: "Making",
      name,
      path,
      line: newFolderLine(path),
      outcomeOf: async (end) => {
        const isThere = await this.#isThere(folder.targetId, path);
        if (typeof end === "string") return failed(whyNotSeen(end));
        if (!isThere || end.exitCode !== 0) return failed(wasNotMade(name));
        return { worked: true, says: `Made ${name}.`, changedName: name };
      },
    });
  }

  async #rename(folder: FolderOfChange, oldName: string, name: string): Promise<void> {
    const [from, to] = [childOf(folder.path, oldName), childOf(folder.path, name)];
    await this.#run({
      folder,
      doing: "Renaming",
      name: oldName,
      path: from,
      line: renameLine(from, to),
      outcomeOf: async (end) => {
        const oldIsThere = await this.#isThere(folder.targetId, from);
        const newIsThere = await this.#isThere(folder.targetId, to);
        if (!oldIsThere && newIsThere) {
          const says = `Renamed ${oldName} to ${name}.`;
          return { worked: true, says, changedName: name, whereNow: movedBetween(from, to) };
        }
        if (typeof end === "string") return failed(whyNotSeen(end));
        if (!oldIsThere) return failed(isGone(oldName));
        return failed(newIsThere ? wasTakenMeanwhile(name) : wasNotRenamed(oldName));
      },
    });
  }

  async #delete({ folder, entry, path }: QuestionPanel): Promise<void> {
    const { name } = entry;
    await this.#run({
      folder,
      doing: "Deleting",
      name,
      path,
      line: deleteLine(path, entry),
      outcomeOf: async (end) => {
        if (!(await this.#isThere(folder.targetId, path))) {
          return { worked: true, says: `Deleted ${name}.`, whereNow: isGoneFromDisk };
        }
        const isStill = isRealFolder(entry) ? folderIsStillHere(name) : isStillHere(name);
        const failure = typeof end === "string" ? whyNotSeen(end) : isStill;
        return { ...failed(failure), whereNow: this.#stillOnDisk(folder.targetId) };
      },
    });
  }

  #stillOnDisk(targetId: string): WhereNow {
    return async (path) => {
      const isThere = await this.#isThere(targetId, path).catch(() => true);
      return isThere ? { path } : "gone";
    };
  }

  async #countWhatGoes(
    folder: FolderOfChange,
    path: string,
    holds: QuestionPanel["holds"],
  ): Promise<void> {
    if (holds !== "counting") return;
    const measuring = await this.shell
      .measureFolder(folder.targetId, path)
      .catch((): FolderMeasuring => ({ measured: false, reason: "notConnected" }));
    this.#addToQuestion(folder, { holds: measuring });
  }

  async #findOpenFiles(folder: FolderOfChange, path: string): Promise<void> {
    this.#addToQuestion(folder, { open: await this.files.openAt(folder.targetId, path) });
  }

  #addToQuestion(folder: FolderOfChange, news: Partial<Pick<QuestionPanel, "holds" | "open">>) {
    if (this.#panel?.shows !== "question" || this.#panel.folder !== folder) return;
    this.#panel = { ...this.#panel, ...news };
  }

  #open(panel: ChangePanel, typed = ""): void {
    this.#isPutAway = false;
    if (this.#panel?.shows === "running") return;
    this.#panel = panel;
    this.#refusal = undefined;
    this.typed = typed;
  }

  async #isFree(asked: NamePanel, name: string): Promise<boolean> {
    const { targetId, path: folder } = asked.folder;
    const path = childOf(folder, name);
    const oldPath = asked.renames && childOf(folder, asked.renames.name);
    this.#lookingFor = asked;
    try {
      const isTaken = await this.#isThere(targetId, path);
      const open = await this.files.openAt(targetId, path);
      const renamed = oldPath === undefined ? [] : await this.files.openAt(targetId, oldPath);
      if (this.#panel !== asked) return false;
      const saved = [...open, ...renamed].find((file) => file.isBeingSaved);
      const unsaved = open.find((file) => file.hasUnsavedText);
      if (isTaken) this.#refusal = { name, why: alreadyHere(name, asked.folder) };
      else if (saved) this.#fail(isBeingSaved(saved.name));
      else if (unsaved) this.#refusal = { name, why: openWithUnsavedText(unsaved.name) };
      else return true;
    } catch {
      if (this.#panel === asked) this.#fail(couldNotBeRead);
    } finally {
      this.#stopLookingFor(asked);
    }
    return false;
  }

  async #isNoneBeingSaved(asked: QuestionPanel): Promise<boolean> {
    this.#lookingFor = asked;
    try {
      const open = await this.files.openAt(asked.folder.targetId, asked.path);
      if (this.#panel !== asked) return false;
      const saved = open.find((file) => file.isBeingSaved);
      if (saved) this.#fail(isBeingSaved(saved.name));
      return saved === undefined;
    } finally {
      this.#stopLookingFor(asked);
    }
  }

  #stopLookingFor(asked: ChangePanel): void {
    if (this.#lookingFor === asked) this.#lookingFor = undefined;
  }

  async #isThere(targetId: string, path: string): Promise<boolean> {
    const reading = await this.shell.browse(targetId, path);
    if (reading.opened) return true;
    if (reading.reason === "notConnected") throw new Error("the machine is not connected");
    return reading.reason !== "missing";
  }

  async #run(change: Change): Promise<void> {
    const { folder, doing, name } = change;
    this.#panel = { shows: "running", doing, name, isSlow: false, blockId: undefined };
    const slow = setTimeout(() => this.#updateRunning({ isSlow: true }), offersTheBlockAfterMs);
    const { end, outcome } = await this.#changeTheDisk(change);
    const says = outcome.worked ? outcome.says : outcome.heading;
    const changedName = outcome.worked ? outcome.changedName : undefined;
    await this.onEnded({ folder, says, changedName });
    clearTimeout(slow);
    if (outcome.worked) this.#panel = undefined;
    else this.#fail(outcome, typeof end === "string" ? undefined : this.#blockRunning());
  }

  async #changeTheDisk({ folder, path, line, outcomeOf }: Change): Promise<ChangedDisk> {
    const changed = Promise.withResolvers<ChangedDisk>();
    await this.files.whileChanging(folder.targetId, [path], async () => {
      const isLeft = this.shell.sessionId !== folder.sessionId;
      const end = isLeft ? "notTaken" : await this.#endOf(line);
      const outcome = await outcomeOf(end).catch(() => failed(couldNotBeRead));
      changed.resolve({ end, outcome });
      return outcome.whereNow ?? staysWhereItIs;
    });
    return changed.promise;
  }

  async #endOf(line: string): Promise<LineEnd> {
    const blockId = await this.shell.run(line);
    if (blockId === undefined) return "notTaken";
    this.#updateRunning({ blockId });
    return this.shell.blocks.endOf(blockId);
  }

  #updateRunning(news: Partial<Pick<RunningPanel, "isSlow" | "blockId">>): void {
    if (this.#panel?.shows === "running") this.#panel = { ...this.#panel, ...news };
  }

  #blockRunning(): BlockId | undefined {
    return this.#panel?.shows === "running" ? this.#panel.blockId : undefined;
  }

  #fail({ heading, why }: Failure, blockId?: BlockId): void {
    this.#isPutAway = false;
    this.#panel = { shows: "failed", heading, why, blockId };
  }
}

const staysWhereItIs: WhereNow = async (path) => ({ path });

const isGoneFromDisk: WhereNow = async () => "gone";

function movedBetween(from: string, to: string): WhereNow {
  return async (path) => ({ path: to + path.slice(from.length) });
}

function whyNotSeen(end: "lost" | "notTaken"): Failure {
  return end === "lost" ? shellWasLeft : lineNotTaken;
}

function failed(failure: Failure): FailedOutcome {
  return { worked: false, ...failure };
}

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
  wasNotMade,
  wasNotRenamed,
  wasTakenMeanwhile,
  type Failure,
} from "./change-failures";
import { deleteLine, isRealFolder, newFolderLine, renameLine } from "./change-lines";
import {
  failed,
  whyNotSeen,
  type ArrivedEntries,
  type ChangeReport,
  type LineEnd,
  type Outcome,
} from "./change-outcome";
import { childOf } from "./crumbs";
import {
  alreadyHere,
  checkName,
  nameInAField,
  openWithUnsavedText,
  type FolderToNameIn,
  type NameCheck,
} from "./new-name";
import { isThere, whetherStillThere } from "./on-disk";
import {
  lineOf,
  namesOf,
  pathsOf,
  SeveralEntries,
  type FolderToPutIn,
  type MarkedEntries,
  type SeveralChange,
} from "./several-entries";
import type { FoldersHold } from "./several-sentences";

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
  folder: Pick<FolderOfChange, "targetId" | "path">;
  says: string;
  changedName?: string;
  arrived?: ArrivedEntries;
}

export type ChangePanel =
  | ActionsPanel
  | NamePanel
  | QuestionPanel
  | SeveralQuestionPanel
  | RunningPanel
  | ReportPanel
  | FailedPanel;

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
  marked: MarkedEntries | undefined;
}

interface SeveralQuestionPanel {
  shows: "severalQuestion";
  marked: MarkedEntries;
  holds: FoldersHold | "counting" | undefined;
  open: OpenFile[] | undefined;
}

export interface RunningPanel {
  shows: "running";
  doing: "Making" | "Renaming" | "Deleting" | "Moving" | "Copying";
  names: readonly string[];
  isSlow: boolean;
  blockId: BlockId | undefined;
}

interface ReportPanel extends ChangeReport {
  shows: "report";
  blockId: BlockId | undefined;
}

interface FailedPanel extends Failure {
  shows: "failed";
  blockId: BlockId | undefined;
}

interface Change {
  folder: EndedChange["folder"] & Pick<FolderOfChange, "sessionId">;
  doing: RunningPanel["doing"];
  names: readonly string[];
  paths: readonly string[];
  line: string;
  outcomeOf(end: LineEnd): Promise<Outcome>;
}

interface ChangedDisk {
  end: LineEnd;
  outcome: Outcome;
}

const offersTheBlockAfterMs = 2000;
const doingWords = { move: "Moving", copy: "Copying", delete: "Deleting" } as const;

export class EntryChange {
  typed = $state("");
  #panel = $state.raw<ChangePanel | undefined>();
  #isPutAway = $state(false);
  #ranIn = $state.raw<SessionId | undefined>();
  #lookingFor = $state.raw<ChangePanel | undefined>();
  #refusal = $state.raw<{ name: string; why: string } | undefined>();
  readonly #several: SeveralEntries;

  constructor(
    private readonly shell: ShellOfChanges,
    private readonly files: FilesInEditor,
    private readonly onEnded: (ended: EndedChange) => Promise<void>,
    private readonly onReportRead: (stayed: ArrivedEntries) => void = () => undefined,
  ) {
    this.#several = new SeveralEntries(shell, files);
  }

  get panel(): ChangePanel | undefined {
    return this.#isPutAway ? undefined : this.#panel;
  }

  get isLooking(): boolean {
    return this.#lookingFor !== undefined && this.#lookingFor === this.#panel;
  }

  get running(): RunningPanel | undefined {
    return this.#panel?.shows === "running" ? this.#panel : undefined;
  }

  get ranIn(): SessionId | undefined {
    return this.#ranIn;
  }

  get isRunning(): boolean {
    return this.running !== undefined;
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
    if (panel?.shows !== "question" && panel?.shows !== "severalQuestion") return false;
    return panel.holds !== "counting" && panel.open !== undefined;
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

  askWhetherToDelete(marked?: MarkedEntries): void {
    if (this.#panel?.shows !== "actions" || this.#panel.whyNot !== undefined) return;
    const { folder, entry } = this.#panel;
    const path = childOf(folder.path, entry.name);
    const holds = isRealFolder(entry) ? "counting" : undefined;
    this.#open({ shows: "question", folder, entry, path, holds, open: undefined, marked });
    void this.#countWhatGoes(folder, path, holds);
    void this.#findOpenFiles(folder, path);
  }

  askWhetherToDeleteSeveral(marked: MarkedEntries): void {
    const holds = marked.entries.some(isRealFolder) ? "counting" : undefined;
    this.#open({ shows: "severalQuestion", marked, holds, open: undefined });
    void this.#several.openAmong(marked).then((open) => this.#addToTheQuestion(marked, { open }));
    if (holds === undefined) return;
    void this.#several
      .countWhatGoes(marked)
      .then((sum) => this.#addToTheQuestion(marked, { holds: sum }));
  }

  async moveInto(marked: MarkedEntries, into: FolderToPutIn): Promise<void> {
    await this.#changeSeveral({ does: "move", marked, into });
  }

  async copyInto(marked: MarkedEntries, into: FolderToPutIn): Promise<void> {
    await this.#changeSeveral({ does: "copy", marked, into });
  }

  putAway(): void {
    const panel = this.#panel;
    if (panel?.shows === "running") this.#isPutAway = true;
    else this.#panel = undefined;
    if (panel?.shows === "report") this.onReportRead(panel.stayed);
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
    if (!this.isQuestionComplete || this.isLooking) return;
    if (asked?.shows !== "severalQuestion" && asked?.shows !== "question") return;
    if (!(await this.#stillSaysWhatStaysOpen(asked))) return;
    if (asked.shows === "severalQuestion") {
      await this.#changeSeveral({ does: "delete", marked: asked.marked });
    } else {
      const mayStart = asked.marked
        ? await this.#passesTheLastChecks({ does: "delete", marked: asked.marked })
        : await this.#isNoneBeingSaved(asked);
      if (mayStart) await this.#delete(asked);
    }
  }

  async #changeSeveral(change: SeveralChange): Promise<void> {
    if (this.isRunning || !(await this.#passesTheLastChecks(change))) return;
    await this.#run({
      folder: folderToShowAfter(change),
      doing: doingWords[change.does],
      names: namesOf(change.marked),
      paths: pathsOf(change),
      line: lineOf(change),
      outcomeOf: (end) => this.#several.outcomeOf(change, end),
    });
  }

  async #passesTheLastChecks(change: SeveralChange): Promise<boolean> {
    this.#open(runningPanel(doingWords[change.does], namesOf(change.marked)));
    const whyNot = await this.#several.whyNotNow(change);
    if (whyNot === undefined) return true;
    await this.onEnded({ folder: folderToShowAfter(change), says: whyNot.heading });
    this.#fail(whyNot);
    return false;
  }

  async #makeFolder(folder: FolderOfChange, name: string): Promise<void> {
    const path = childOf(folder.path, name);
    await this.#run({
      folder,
      doing: "Making",
      names: [name],
      paths: [path],
      line: newFolderLine(path),
      outcomeOf: async (end) => {
        const isMade = await isThere(this.shell, folder.targetId, path);
        if (typeof end === "string") return failed(whyNotSeen(end));
        if (!isMade || end.exitCode !== 0) return failed(wasNotMade(name));
        return { ended: "worked", says: `Made ${name}.`, changedName: name };
      },
    });
  }

  async #rename(folder: FolderOfChange, oldName: string, name: string): Promise<void> {
    const [from, to] = [childOf(folder.path, oldName), childOf(folder.path, name)];
    await this.#run({
      folder,
      doing: "Renaming",
      names: [oldName],
      paths: [from],
      line: renameLine(from, to),
      outcomeOf: async (end) => {
        const oldIsThere = await isThere(this.shell, folder.targetId, from);
        const newIsThere = await isThere(this.shell, folder.targetId, to);
        if (!oldIsThere && newIsThere) {
          const says = `Renamed ${oldName} to ${name}.`;
          return { ended: "worked", says, changedName: name, whereNow: movedBetween(from, to) };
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
      names: [name],
      paths: [path],
      line: deleteLine(path, entry),
      outcomeOf: async (end) => {
        if (!(await isThere(this.shell, folder.targetId, path))) {
          return { ended: "worked", says: `Deleted ${name}.`, whereNow: isGoneFromDisk };
        }
        const isStill = isRealFolder(entry) ? folderIsStillHere(name) : isStillHere(name);
        const failure = typeof end === "string" ? whyNotSeen(end) : isStill;
        return { ...failed(failure), whereNow: whetherStillThere(this.shell, folder.targetId) };
      },
    });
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

  #addToTheQuestion(
    marked: MarkedEntries,
    news: Partial<Pick<SeveralQuestionPanel, "holds" | "open">>,
  ): void {
    if (this.#panel?.shows !== "severalQuestion" || this.#panel.marked !== marked) return;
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
      const isTaken = await isThere(this.shell, targetId, path);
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

  async #stillSaysWhatStaysOpen(asked: QuestionPanel | SeveralQuestionPanel): Promise<boolean> {
    this.#lookingFor = asked;
    try {
      const open =
        asked.shows === "question"
          ? await this.files.openAt(asked.folder.targetId, asked.path)
          : await this.#several.openAmong(asked.marked);
      if (this.#panel !== asked) return false;
      if (open.some(({ isBeingSaved }) => isBeingSaved)) return true;
      if (namesOfUnsaved(open) === namesOfUnsaved(asked.open!)) return true;
      this.#panel = { ...asked, open };
      return false;
    } finally {
      this.#stopLookingFor(asked);
    }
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

  async #run(change: Change): Promise<void> {
    const { folder, doing, names } = change;
    this.#ranIn = folder.sessionId;
    this.#panel = runningPanel(doing, names);
    const slow = setTimeout(() => this.#updateRunning({ isSlow: true }), offersTheBlockAfterMs);
    const { end, outcome } = await this.#changeTheDisk(change);
    const blockId = typeof end === "string" ? undefined : this.#blockRunning();
    await this.onEnded({ folder, ...whatToTellOf(outcome) });
    clearTimeout(slow);
    if (outcome.ended === "worked") this.#panel = undefined;
    else if (outcome.ended === "failed") this.#fail(outcome, blockId);
    else this.#show({ shows: "report", ...outcome.report, blockId });
  }

  async #changeTheDisk({ folder, paths, line, outcomeOf }: Change): Promise<ChangedDisk> {
    const changed = Promise.withResolvers<ChangedDisk>();
    await this.files.whileChanging(folder.targetId, paths, async () => {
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
    if (this.running) this.#panel = { ...this.running, ...news };
  }

  #blockRunning(): BlockId | undefined {
    return this.running?.blockId;
  }

  #fail({ heading, why }: Failure, blockId?: BlockId): void {
    this.#show({ shows: "failed", heading, why, blockId });
  }

  #show(panel: ChangePanel): void {
    this.#isPutAway = false;
    this.#panel = panel;
  }
}

function runningPanel(doing: RunningPanel["doing"], names: readonly string[]): RunningPanel {
  return { shows: "running", doing, names, isSlow: false, blockId: undefined };
}

function folderToShowAfter(change: SeveralChange): Change["folder"] {
  const { targetId, sessionId, folder } = change.marked;
  return { targetId, sessionId, path: change.does === "delete" ? folder : change.into.path };
}

function whatToTellOf(outcome: Outcome): Omit<EndedChange, "folder"> {
  if (outcome.ended === "failed") return { says: outcome.heading };
  if (outcome.ended === "inPart") {
    return { says: outcome.report.heading, arrived: outcome.arrived };
  }
  return { says: outcome.says, changedName: outcome.changedName, arrived: outcome.arrived };
}

function namesOfUnsaved(open: readonly OpenFile[]): string {
  const unsaved = open.filter(({ hasUnsavedText }) => hasUnsavedText).map(({ name }) => name);
  return JSON.stringify(unsaved.sort());
}

const staysWhereItIs: WhereNow = async (path) => ({ path });

const isGoneFromDisk: WhereNow = async () => "gone";

function movedBetween(from: string, to: string): WhereNow {
  return async (path) => ({ path: to + path.slice(from.length) });
}

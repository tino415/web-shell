import type { DirectoryReading } from "../../../shared/files";
import type { BlockId, SessionId } from "../../../shared/protocol";
import type { BlockEnd } from "../blocks/block-store.svelte";
import type { OpenFile } from "../text/file-commands";
import {
  couldNotBeRead,
  isBeingSaved,
  lineNotTaken,
  shellWasLeft,
  wasNotMade,
  type Failure,
} from "./change-failures";
import { newFolderLine } from "./change-lines";
import { childOf } from "./crumbs";
import {
  alreadyHere,
  checkName,
  openWithUnsavedText,
  type FolderToNameIn,
  type NameCheck,
} from "./new-name";

export interface ShellOfChanges {
  readonly sessionId: SessionId | undefined;
  readonly blocks: { endOf(blockId: BlockId): Promise<BlockEnd | "lost"> };
  browse(targetId: string, path: string): Promise<DirectoryReading>;
  run(line: string): Promise<BlockId | undefined>;
}

export interface FilesInEditor {
  openAt(targetId: string, path: string): Promise<OpenFile[]>;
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

export type ChangePanel = NamePanel | RunningPanel | FailedPanel;

interface NamePanel {
  shows: "name";
  folder: FolderOfChange;
}

interface RunningPanel {
  shows: "running";
  doing: "Making";
  name: string;
  isSlow: boolean;
  blockId: BlockId | undefined;
}

interface FailedPanel extends Failure {
  shows: "failed";
  blockId: BlockId | undefined;
}

type LineEnd = BlockEnd | "lost" | "notTaken";
type Outcome = { worked: true; says: string; changedName?: string } | FailedOutcome;
type FailedOutcome = { worked: false } & Failure;

interface Change {
  folder: FolderOfChange;
  doing: RunningPanel["doing"];
  name: string;
  line: string;
  outcomeOf(end: LineEnd): Promise<Outcome>;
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
    const check = checkName(this.typed, this.#panel.folder);
    const refusal = this.#refusal;
    return refusal?.name === check.name ? { usable: false, ...refusal } : check;
  }

  askForAFolderName(folder: FolderOfChange): void {
    this.#open({ shows: "name", folder }, "");
  }

  putAway(): void {
    if (this.#panel?.shows === "running") this.#isPutAway = true;
    else this.#panel = undefined;
  }

  async submitName(): Promise<void> {
    const [asked, { usable, name }] = [this.#panel, this.nameCheck];
    if (asked?.shows !== "name" || !usable || this.isLooking) return;
    if (await this.#isFree(asked, name)) await this.#makeFolder(asked.folder, name);
  }

  async #makeFolder(folder: FolderOfChange, name: string): Promise<void> {
    const path = childOf(folder.path, name);
    await this.#run({
      folder,
      doing: "Making",
      name,
      line: newFolderLine(path),
      outcomeOf: async (end) => {
        const isThere = await this.#isThere(folder.targetId, path);
        if (typeof end === "string") return failed(whyNotSeen(end));
        if (!isThere || end.exitCode !== 0) return failed(wasNotMade(name));
        return { worked: true, says: `Made ${name}.`, changedName: name };
      },
    });
  }

  #open(panel: ChangePanel, typed: string): void {
    this.#isPutAway = false;
    if (this.#panel?.shows === "running") return;
    this.#panel = panel;
    this.#refusal = undefined;
    this.typed = typed;
  }

  async #isFree(asked: NamePanel, name: string): Promise<boolean> {
    const { targetId, path: folder } = asked.folder;
    const path = childOf(folder, name);
    this.#lookingFor = asked;
    try {
      const isTaken = await this.#isThere(targetId, path);
      const open = await this.files.openAt(targetId, path);
      if (this.#panel !== asked) return false;
      const saved = open.find((file) => file.isBeingSaved);
      const unsaved = open.find((file) => file.hasUnsavedText);
      if (isTaken) this.#refusal = { name, why: alreadyHere(name, asked.folder) };
      else if (saved) this.#fail(isBeingSaved(saved.name));
      else if (unsaved) this.#refusal = { name, why: openWithUnsavedText(unsaved.name) };
      else return true;
    } catch {
      if (this.#panel === asked) this.#fail(couldNotBeRead);
    } finally {
      this.#lookingFor = undefined;
    }
    return false;
  }

  async #isThere(targetId: string, path: string): Promise<boolean> {
    const reading = await this.shell.browse(targetId, path);
    if (reading.opened) return true;
    if (reading.reason === "notConnected") throw new Error("the machine is not connected");
    return reading.reason !== "missing";
  }

  async #run({ folder, doing, name, line, outcomeOf }: Change): Promise<void> {
    if (this.shell.sessionId !== folder.sessionId) return this.#fail(lineNotTaken);
    this.#panel = { shows: "running", doing, name, isSlow: false, blockId: undefined };
    const slow = setTimeout(() => this.#updateRunning({ isSlow: true }), offersTheBlockAfterMs);
    const end = await this.#endOf(line);
    const outcome = await outcomeOf(end).catch(() => failed(couldNotBeRead));
    const says = outcome.worked ? outcome.says : outcome.heading;
    const changedName = outcome.worked ? outcome.changedName : undefined;
    await this.onEnded({ folder, says, changedName });
    clearTimeout(slow);
    if (outcome.worked) this.#panel = undefined;
    else this.#fail(outcome, typeof end === "string" ? undefined : this.#blockRunning());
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

function whyNotSeen(end: "lost" | "notTaken"): Failure {
  return end === "lost" ? shellWasLeft : lineNotTaken;
}

function failed(failure: Failure): FailedOutcome {
  return { worked: false, ...failure };
}

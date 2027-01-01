import type { BrowsedEntry, FolderMeasuring } from "../../../shared/files";
import { maxLineLength } from "../../../shared/line-limit";
import type { SessionId } from "../../../shared/protocol";
import { abbreviateHome, isInside } from "../machine/paths";
import type { OpenFile, WhereNow } from "../text/file-commands";
import { whyTaken } from "./carrying";
import {
  couldNotBeRead,
  isBeingSaved,
  isGone,
  shellSaysWhy,
  type Failure,
} from "./change-failures";
import { copyLine, deleteSeveralLine, isRealFolder, moveLine } from "./change-lines";
import {
  endedWell,
  failed,
  whyNotSeen,
  type ChangeReport,
  type LineEnd,
  type Outcome,
} from "./change-outcome";
import { childOf } from "./crumbs";
import type { FilesInEditor, ShellOfChanges } from "./entry-change.svelte";
import { openWithUnsavedText } from "./new-name";
import { namesIn, namesThere, readingOf, whetherStillThere } from "./on-disk";
import {
  allArrived,
  allDeleted,
  tooManyForOneLine,
  whatArrived,
  whatWasDeleted,
  type FoldersHold,
} from "./several-sentences";
import { whyUnchangeable, type InUseOnMachine } from "./unchangeable";
import {
  hasArrived,
  isAllDone,
  whatIsLeft,
  whereEachIs,
  type Carrying,
  type Whereabouts,
} from "./what-happened";

export interface MarkedEntries {
  targetId: string;
  sessionId: SessionId;
  folder: string;
  entries: readonly BrowsedEntry[];
  inUse(): InUseOnMachine;
}

export interface FolderToPutIn {
  path: string;
  showsHidden: boolean;
}

export type SeveralChange = Carry | DeleteSeveral;

interface Carry {
  does: Carrying;
  marked: MarkedEntries;
  into: FolderToPutIn;
}

interface DeleteSeveral {
  does: "delete";
  marked: MarkedEntries;
}

const countsForMs = 5000;

export class SeveralEntries {
  constructor(
    private readonly shell: ShellOfChanges,
    private readonly files: FilesInEditor,
  ) {}

  async whyNotNow(change: SeveralChange): Promise<Failure | undefined> {
    try {
      return (
        (await this.#whyNotAsMarked(change.marked)) ??
        whyInUse(change.marked) ??
        (change.does === "delete" ? undefined : await this.#whyNotInto(change)) ??
        (await this.#whyOpen(change)) ??
        whyTooLong(change)
      );
    } catch {
      return couldNotBeRead;
    }
  }

  async outcomeOf(change: SeveralChange, end: LineEnd): Promise<Outcome> {
    return change.does === "delete"
      ? this.#outcomeOfDeleting(change, end)
      : this.#outcomeOfCarrying(change, end);
  }

  async openAmong(marked: MarkedEntries): Promise<OpenFile[]> {
    return this.#openAt(marked.targetId, oldPathsOf(marked));
  }

  async countWhatGoes({ targetId, folder, entries }: MarkedEntries): Promise<FoldersHold> {
    const timeIsUp = Promise.withResolvers<"timeIsUp">();
    const timer = setTimeout(() => timeIsUp.resolve("timeIsUp"), countsForMs);
    let sum: FoldersHold = { files: 0, folders: 0, bytes: 0, whole: true };
    try {
      for (const { name } of entries.filter(isRealFolder)) {
        const counting = this.shell.measureFolder(targetId, childOf(folder, name));
        const count = await Promise.race([counting.catch(notMeasured), timeIsUp.promise]);
        if (count === "timeIsUp") return { ...sum, whole: false };
        sum = withCountOf(sum, count);
      }
      return sum;
    } finally {
      clearTimeout(timer);
    }
  }

  async #whyNotAsMarked({
    targetId,
    folder,
    entries,
  }: MarkedEntries): Promise<Failure | undefined> {
    const reading = await readingOf(this.shell, targetId, folder);
    if (!reading.opened && reading.reason === "denied") return couldNotBeRead;
    const listed = new Map(
      reading.opened ? reading.entries.map((entry) => [entry.name, entry] as const) : [],
    );
    for (const marked of entries) {
      const now = listed.get(marked.name);
      const isTheSame = now
        ? isSameKind(now, marked)
        : reading.opened &&
          reading.truncated &&
          (await this.#isBeyondTheList(targetId, folder, marked));
      if (!isTheSame) return isGone(marked.name);
    }
    return undefined;
  }

  async #isBeyondTheList(targetId: string, folder: string, marked: BrowsedEntry): Promise<boolean> {
    if (marked.isLink) return false;
    const reading = await readingOf(this.shell, targetId, childOf(folder, marked.name));
    if (!reading.opened && reading.reason === "missing") return false;
    const isFolder = reading.opened || reading.reason === "denied";
    return isFolder === (marked.kind === "directory");
  }

  async #whyNotInto({ marked, into }: Carry): Promise<Failure | undefined> {
    const { targetId, entries } = marked;
    const reading = await readingOf(this.shell, targetId, into.path);
    if (!reading.opened) return couldNotBeRead;
    const names = entries.map(({ name }) => name);
    const taken = await namesIn(this.shell, targetId, into.path, names, reading);
    return refusal(whyTaken([...taken], into.showsHidden));
  }

  async #whyOpen(change: SeveralChange): Promise<Failure | undefined> {
    const { marked } = change;
    const among = await this.openAmong(marked);
    const inTheWay = await this.#openAt(marked.targetId, newPathsOf(change));
    const saved = [...among, ...inTheWay].find((file) => file.isBeingSaved);
    if (saved) return isBeingSaved(saved.name);
    const unsaved = inTheWay.find((file) => file.hasUnsavedText);
    return unsaved && refusal(openWithUnsavedText(unsaved.name));
  }

  async #openAt(targetId: string, paths: readonly string[]): Promise<OpenFile[]> {
    return (await Promise.all(paths.map((path) => this.files.openAt(targetId, path)))).flat();
  }

  async #outcomeOfCarrying(change: Carry, end: LineEnd): Promise<Outcome> {
    const { does, marked, into } = change;
    const { targetId, folder } = marked;
    const names = namesOf(marked);
    const whereabouts = whereEachIs(names, {
      from: await namesThere(this.shell, targetId, folder, names),
      to: await namesThere(this.shell, targetId, into.path, names),
    });
    const arrivedNames = names.filter((name) => hasArrived(does, whereabouts.get(name)!));
    const arrived = { folder: into.path, names: arrivedNames };
    const whereNow = this.#whereNowAfterCarrying(change, whereabouts);
    if (isAllDone(does, whereabouts, end)) {
      const says = allArrived(does, names, shown(into.path, marked));
      return { ended: "worked", says, arrived, whereNow };
    }
    const nothingHappened = [...whereabouts.values()].every((where) => where === "stayed");
    if (end === "notTaken" && nothingHappened) return failed(whyNotSeen(end));
    const sentences = whatArrived({
      carrying: does,
      from: shown(folder, marked),
      to: shown(into.path, marked),
      whereabouts,
      foldersMayBeIncomplete:
        does === "copy" &&
        !endedWell(end) &&
        marked.entries.some((entry) => isRealFolder(entry) && arrivedNames.includes(entry.name)),
    });
    const left = names.filter((name) => !arrivedNames.includes(name));
    const stayed = { folder, names: left.length === 0 ? names : left };
    return { ended: "inPart", report: reportOf(sentences, end, stayed), arrived, whereNow };
  }

  #whereNowAfterCarrying(
    { does, marked, into }: Carry,
    whereabouts: ReadonlyMap<string, Whereabouts>,
  ): WhereNow {
    const whetherItIsThere = whetherStillThere(this.shell, marked.targetId);
    return async (path) => {
      for (const [name, where] of whereabouts) {
        const [from, to] = [childOf(marked.folder, name), childOf(into.path, name)];
        const isInTheNew = where === "went" || where === "inBoth";
        if (isInside(path, to)) return isInTheNew ? "gone" : { path };
        if (!isInside(path, from) || does === "copy" || where === "stayed") continue;
        return where === "went" ? { path: to + path.slice(from.length) } : whetherItIsThere(path);
      }
      return { path };
    };
  }

  async #outcomeOfDeleting({ marked }: DeleteSeveral, end: LineEnd): Promise<Outcome> {
    const { targetId, folder, entries } = marked;
    const names = namesOf(marked);
    const left = whatIsLeft(names, await namesThere(this.shell, targetId, folder, names));
    const stayed = names.filter((name) => left.get(name) === "stillHere");
    const isFolder = (name: string) =>
      entries.some((entry) => entry.name === name && isRealFolder(entry));
    const whetherItIsThere = whetherStillThere(this.shell, targetId);
    const whereNow: WhereNow = async (path) => {
      const name = names.find((each) => isInside(path, childOf(folder, each)));
      if (name === undefined) return { path };
      if (left.get(name) === "gone") return "gone";
      return isFolder(name) ? whetherItIsThere(path) : { path };
    };
    if (stayed.length === 0) return { ended: "worked", says: allDeleted(names), whereNow };
    if (end === "notTaken" && stayed.length === names.length) return failed(whyNotSeen(end));
    const report = reportOf(whatWasDeleted(left, isFolder), end, { folder, names: stayed });
    return { ended: "inPart", report, whereNow };
  }
}

export function namesOf({ entries }: MarkedEntries): string[] {
  return entries.map(({ name }) => name);
}

export function pathsOf(change: SeveralChange): string[] {
  return [...oldPathsOf(change.marked), ...newPathsOf(change)];
}

export function lineOf(change: SeveralChange): string {
  const { does, marked } = change;
  if (does === "move") return moveLine(oldPathsOf(marked), change.into.path);
  if (does === "copy") return copyLine(oldPathsOf(marked), change.into.path);
  const pathsWhere = (isWanted: (entry: BrowsedEntry) => boolean) =>
    marked.entries.filter(isWanted).map(({ name }) => childOf(marked.folder, name));
  return deleteSeveralLine(
    pathsWhere((entry) => !isRealFolder(entry)),
    pathsWhere(isRealFolder),
  );
}

function oldPathsOf({ folder, entries }: MarkedEntries): string[] {
  return entries.map(({ name }) => childOf(folder, name));
}

function newPathsOf(change: SeveralChange): string[] {
  if (change.does === "delete") return [];
  const { marked, into } = change;
  return marked.entries.map(({ name }) => childOf(into.path, name));
}

function whyInUse(marked: MarkedEntries): Failure | undefined {
  const inUse = marked.inUse();
  const reasons = oldPathsOf(marked).map((path) => whyUnchangeable(path, inUse));
  return refusal(reasons.find((why) => why !== undefined));
}

function whyTooLong(change: SeveralChange): Failure | undefined {
  return refusal(lineOf(change).length > maxLineLength ? tooManyForOneLine : undefined);
}

function refusal(sentence: string | undefined): Failure | undefined {
  return sentence === undefined ? undefined : { heading: sentence, why: "" };
}

function isSameKind(a: BrowsedEntry, b: BrowsedEntry): boolean {
  return a.kind === b.kind && a.isLink === b.isLink;
}

function reportOf(
  sentences: Pick<ChangeReport, "heading" | "lines">,
  end: LineEnd,
  stayed: ChangeReport["stayed"],
): ChangeReport {
  const why = typeof end === "string" ? whyNotSeen(end).heading : shellSaysWhy;
  return { ...sentences, why, stayed };
}

function shown(path: string, { inUse }: MarkedEntries): string {
  const { home } = inUse();
  return home === undefined ? path : abbreviateHome(path, home);
}

function notMeasured(): FolderMeasuring {
  return { measured: false, reason: "notConnected" };
}

function withCountOf(sum: FoldersHold, count: FolderMeasuring): FoldersHold {
  if (!count.measured) return { ...sum, whole: false };
  return {
    files: sum.files + count.files,
    folders: sum.folders + count.folders,
    bytes: sum.bytes + count.bytes,
    whole: sum.whole && count.whole,
  };
}

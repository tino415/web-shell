import type { BrowsedEntry } from "../../../shared/files";
import type { OpenFile } from "../text/file-commands";
import { isRealFolder } from "./change-lines";
import { whatHappensToTheOpen } from "./delete-question";
import { amountWords, type Amount } from "./entry-format";
import { alreadyHere } from "./new-name";
import { hasArrived, type AfterDelete, type Carrying, type Whereabouts } from "./what-happened";

export const markMoreLabel = "Move, copy or mark more…";
export const manageFilesLabel = "Manage files";
export const newShellLabel = "Start shell";
export const keepThemLabel = "Keep them";
export const hereLabels: Record<Carrying, string> = { move: "Move here", copy: "Copy here" };

export const tooManyForOneLine = "Too many entries for one line. Mark fewer.";
export const isCounting = "Counting what is in them…";
export const thereIsNoUndo = "There is no undo.";

export function changesNeedAShell(machine: string): string {
  return `Changes need a shell on ${machine}.`;
}

export function markedCount(count: number): string {
  return `${count} marked`;
}

const doingWords: Record<Carrying, string> = { move: "Moving", copy: "Copying" };
const didWords: Record<Carrying, string> = { move: "Moved", copy: "Copied" };

export function theEntries(names: readonly string[]): string {
  return names.length === 1 ? names[0]! : `${names.length} entries`;
}

export function whatIsCarried(carrying: Carrying, names: readonly string[], from: string): string {
  return `${doingWords[carrying]} ${theEntries(names)} from ${from}`;
}

export function isStillRunning(doing: string, names: readonly string[]): string {
  return `Still ${doing.toLowerCase()} ${theEntries(names)}.`;
}

export function inThisFolderAlready(count: number): string {
  return `${count === 1 ? "It is" : "They are"} in this folder already.`;
}

export function cannotGoIntoItself(name: string): string {
  return `“${name}” cannot go into itself.`;
}

export function areAlreadyHere(
  names: readonly [string, ...string[]],
  folder: { showsHidden: boolean },
): string {
  const [first, ...others] = names;
  if (others.length === 0) return alreadyHere(first, folder);
  return `“${first}” and ${others.length} more are already here. Nothing is overwritten.`;
}

export function allArrived(carrying: Carrying, names: readonly string[], to: string): string {
  return `${didWords[carrying]} ${theEntries(names)} to ${to}.`;
}

export function allDeleted(names: readonly string[]): string {
  return `Deleted ${theEntries(names)}.`;
}

interface SentencesOfAReport {
  heading: string;
  lines: string[];
}

export interface EndedCarrying {
  carrying: Carrying;
  from: string;
  to: string;
  whereabouts: ReadonlyMap<string, Whereabouts>;
  foldersMayBeIncomplete: boolean;
}

export function whatArrived(ended: EndedCarrying): SentencesOfAReport {
  const { carrying, to, whereabouts, foldersMayBeIncomplete } = ended;
  const left = [...whereabouts].filter(([, where]) => !hasArrived(carrying, where));
  const incomplete = `Some of what the folders hold may be missing in ${to}.`;
  return {
    heading:
      left.length === 0 && carrying === "copy"
        ? "The copy did not finish."
        : countThatWent(didWords[carrying], whereabouts.size - left.length, whereabouts.size),
    lines: [
      ...namedAtMostThree(
        left,
        ([name, where]) => whereIsIt(name, where, ended),
        ([, where]) => carrying === "move" && where === "stayed",
      ),
      ...(foldersMayBeIncomplete ? [incomplete] : []),
    ],
  };
}

export function whatWasDeleted(
  left: ReadonlyMap<string, AfterDelete>,
  isFolder: (name: string) => boolean,
): SentencesOfAReport {
  const still = [...left].filter(([, after]) => after === "stillHere").map(([name]) => name);
  const isStillHere = (name: string) =>
    `${name} is still here.${isFolder(name) ? " Some of what was in it may be gone." : ""}`;
  return {
    heading: countThatWent("Deleted", left.size - still.length, left.size),
    lines: namedAtMostThree(still, isStillHere, () => true),
  };
}

const namedInAReport = 3;

function namedAtMostThree<Left>(
  left: readonly Left[],
  sentenceOf: (each: Left) => string,
  isStillThere: (each: Left) => boolean,
): string[] {
  const unnamed = left.slice(namedInAReport);
  const named = left.slice(0, namedInAReport).map(sentenceOf);
  return unnamed.length === 0 ? named : [...named, theOthers(unnamed, isStillThere)];
}

function theOthers<Left>(others: readonly Left[], isStillThere: (each: Left) => boolean): string {
  if (!others.every(isStillThere)) return `and ${others.length} more did not go.`;
  return `and ${others.length} more ${others.length === 1 ? "is" : "are"} still there.`;
}

function countThatWent(did: string, went: number, of: number): string {
  return went === 0 ? `Nothing was ${did.toLowerCase()}.` : `${did} ${went} of ${of}.`;
}

function whereIsIt(
  name: string,
  where: Whereabouts,
  { carrying, from, to }: EndedCarrying,
): string {
  if (where === "inNeither") return `${name} is in neither folder.`;
  if (where === "inBoth") return `${name} is in both folders.`;
  return carrying === "move" ? `${name} is still in ${from}.` : `${name} is not in ${to}.`;
}

export interface FoldersHold extends Amount {
  whole: boolean;
}

export function foldersHold(count: number, holds: FoldersHold): string {
  const [theFolders, hold, are] =
    count === 1 ? ["The folder", "holds", "is"] : [`The ${count} folders`, "hold", "are"];
  const isNothing = holds.files === 0 && holds.folders === 0;
  if (isNothing && holds.whole) return `${theFolders} ${are} empty.`;
  if (isNothing)
    return `What is in the ${count === 1 ? "folder" : "folders"} could not be counted.`;
  if (holds.whole) return `${theFolders} ${hold} ${amountWords(holds)}.`;
  return `${theFolders} ${hold} at least ${amountWords(holds)}. Not all of it could be counted.`;
}

export function onlyTheLinksGo(links: readonly string[], theirTargetsMayGo = false): string {
  if (links.length === 0) return "";
  const [which, goes, stays, isMarked] =
    links.length === 1
      ? [`“${links[0]}”`, "link goes", "it points to stays", "it is"]
      : [`the ${links.length} links`, "links go", "they point to stays", "they are"];
  const unless = theirTargetsMayGo ? `, unless ${isMarked} marked too` : "";
  return `Of ${which} only the ${goes}. What ${stays}${unless}.`;
}

export interface QuestionAboutSeveral {
  asks: string;
  where: string;
  names: readonly string[];
  rest: string | undefined;
  links: string;
  confirms: string;
}

const namedInAQuestion = 4;

export function questionAbout(
  entries: readonly BrowsedEntry[],
  shownFolder: string,
): QuestionAboutSeveral {
  const names = entries.map(({ name }) => name);
  const unnamed = names.length - namedInAQuestion;
  const links = entries.filter(({ isLink }) => isLink);
  return {
    asks: `Delete ${theEntries(names)}?`,
    where: `in ${shownFolder}`,
    names: names.slice(0, namedInAQuestion),
    rest: unnamed > 0 ? `and ${unnamed} more` : undefined,
    links: onlyTheLinksGo(
      links.map(({ name }) => name),
      links.some((link) => mayLoseItsTarget(link, entries)),
    ),
    confirms: `Delete ${theEntries(names)}`,
  };
}

function mayLoseItsTarget(link: BrowsedEntry, marked: readonly BrowsedEntry[]): boolean {
  return marked.some(
    (other) => isRealFolder(other) || (!other.isLink && link.kind !== "directory"),
  );
}

export function whatTheFoldersHold(
  entries: readonly BrowsedEntry[],
  holds: FoldersHold | "counting" | undefined,
): string {
  if (holds === undefined) return "";
  return holds === "counting"
    ? isCounting
    : foldersHold(entries.filter(isRealFolder).length, holds);
}

export function whatHappensInTheEditor(open: readonly OpenFile[]): string {
  return whatHappensToTheOpen(open, "among them");
}

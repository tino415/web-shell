import { describe, expect, it } from "vitest";
import type { BrowsedEntry } from "../../../shared/files";
import type { OpenFile } from "../text/file-commands";
import { shellSaysWhy } from "./change-failures";
import {
  allArrived,
  allDeleted,
  areAlreadyHere,
  cannotGoIntoItself,
  changesNeedAShell,
  foldersHold,
  hereLabels,
  inThisFolderAlready,
  isCounting,
  isStillRunning,
  keepThemLabel,
  manageFilesLabel,
  markedCount,
  markMoreLabel,
  newShellLabel,
  onlyTheLinksGo,
  questionAbout,
  thereIsNoUndo,
  tooManyForOneLine,
  whatArrived,
  whatHappensInTheEditor,
  whatIsCarried,
  whatTheFoldersHold,
  whatWasDeleted,
} from "./several-sentences";
import type { AfterDelete, Carrying, Whereabouts } from "./what-happened";

const three = ["build", "locked.db", "notes.md"];
const inApp = "~/src/app";
const inDocs = "~/docs";

function arrived(
  carrying: Carrying,
  whereabouts: Record<string, Whereabouts>,
  foldersMayBeIncomplete = false,
) {
  return whatArrived({
    carrying,
    from: inApp,
    to: inDocs,
    whereabouts: new Map(Object.entries(whereabouts)),
    foldersMayBeIncomplete,
  });
}

function deleted(left: Record<string, AfterDelete>, folders: string[] = []) {
  return whatWasDeleted(new Map(Object.entries(left)), (name) => folders.includes(name));
}

function named<State>(count: number, state: State): Record<string, State> {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [`f${index + 1}`, state]));
}

function entry(name: string, more: Partial<BrowsedEntry> = {}): BrowsedEntry {
  return { name, kind: "file", isLink: false, size: 5, modifiedAt: null, ...more };
}

function open(name: string, hasUnsavedText = false): OpenFile {
  return { name, hasUnsavedText, isBeingSaved: false };
}

describe("what is carried", () => {
  it("is counted, and one entry is named", () => {
    expect(whatIsCarried("move", three, inApp)).toBe("Moving 3 entries from ~/src/app");
    expect(whatIsCarried("move", ["notes.md"], inApp)).toBe("Moving notes.md from ~/src/app");
    expect(whatIsCarried("copy", three, inApp)).toBe("Copying 3 entries from ~/src/app");
    expect(whatIsCarried("copy", ["notes.md"], inApp)).toBe("Copying notes.md from ~/src/app");
  });
});

describe("why the folder on screen cannot take it", () => {
  const seen = { showsHidden: true };

  it("is that they are there already", () => {
    expect(inThisFolderAlready(3)).toBe("They are in this folder already.");
    expect(inThisFolderAlready(1)).toBe("It is in this folder already.");
  });

  it("is that a folder cannot go into itself", () => {
    expect(cannotGoIntoItself("build")).toBe("“build” cannot go into itself.");
  });

  it("is that names are taken", () => {
    expect(areAlreadyHere(["notes.md", "build", "a.txt"], seen)).toBe(
      "“notes.md” and 2 more are already here. Nothing is overwritten.",
    );
    expect(areAlreadyHere(["notes.md"], seen)).toBe(
      "“notes.md” is already here. Nothing is overwritten.",
    );
    expect(areAlreadyHere([".env"], { showsHidden: false })).toBe(
      "“.env” is already here, among the hidden ones. Nothing is overwritten.",
    );
  });

  it("is that one line cannot hold them", () => {
    expect(tooManyForOneLine).toBe("Too many entries for one line. Mark fewer.");
  });
});

describe("when all went", () => {
  it("a line says what and where to", () => {
    expect(allArrived("move", three, inDocs)).toBe("Moved 3 entries to ~/docs.");
    expect(allArrived("move", ["notes.md"], inDocs)).toBe("Moved notes.md to ~/docs.");
    expect(allArrived("copy", three, inDocs)).toBe("Copied 3 entries to ~/docs.");
    expect(allArrived("copy", ["notes.md"], inDocs)).toBe("Copied notes.md to ~/docs.");
    expect(allDeleted(three)).toBe("Deleted 3 entries.");
  });
});

describe("the report when some stayed", () => {
  it("names what a move left behind", () => {
    expect(arrived("move", { build: "went", "locked.db": "stayed", "notes.md": "went" })).toEqual({
      heading: "Moved 2 of 3.",
      lines: ["locked.db is still in ~/src/app."],
    });
  });

  it("names three at most", () => {
    expect(arrived("move", named(7, "stayed"))).toEqual({
      heading: "Nothing was moved.",
      lines: [
        "f1 is still in ~/src/app.",
        "f2 is still in ~/src/app.",
        "f3 is still in ~/src/app.",
        "and 4 more are still there.",
      ],
    });
    expect(arrived("move", named(4, "stayed")).lines.at(-1)).toBe("and 1 more is still there.");
  });

  it("says of a copy that the unnamed did not go", () => {
    expect(arrived("copy", named(5, "stayed")).lines.at(-1)).toBe("and 2 more did not go.");
  });

  it("does not say that the unnamed are still there when they are not", () => {
    expect(arrived("move", named(5, "inNeither")).lines.at(-1)).toBe("and 2 more did not go.");
    expect(arrived("copy", { ...named(4, "stayed"), "a.txt": "inNeither" }).lines.at(-1)).toBe(
      "and 2 more did not go.",
    );
  });

  it("names what is in both folders and what is in neither", () => {
    expect(arrived("move", { build: "inBoth", "old.log": "inNeither", "a.txt": "went" })).toEqual({
      heading: "Moved 1 of 3.",
      lines: ["build is in both folders.", "old.log is in neither folder."],
    });
  });

  it("names what a copy did not bring", () => {
    expect(arrived("copy", { build: "stayed", "a.txt": "inBoth", "b.txt": "inBoth" })).toEqual({
      heading: "Copied 2 of 3.",
      lines: ["build is not in ~/docs."],
    });
    expect(arrived("copy", { build: "stayed" }).heading).toBe("Nothing was copied.");
  });

  it("says that a copy with every name there did not finish", () => {
    expect(arrived("copy", { build: "inBoth", "a.txt": "inBoth" }, true)).toEqual({
      heading: "The copy did not finish.",
      lines: ["Some of what the folders hold may be missing in ~/docs."],
    });
    expect(arrived("copy", { "a.txt": "inBoth" }).lines).toEqual([]);
  });

  it("names what a delete left, and what it may have left half", () => {
    expect(deleted({ a: "gone", b: "gone", "locked.db": "stillHere" })).toEqual({
      heading: "Deleted 2 of 3.",
      lines: ["locked.db is still here."],
    });
    expect(deleted({ build: "stillHere" }, ["build"])).toEqual({
      heading: "Nothing was deleted.",
      lines: ["build is still here. Some of what was in it may be gone."],
    });
    expect(deleted(named(7, "stillHere")).lines.at(-1)).toBe("and 4 more are still there.");
  });

  it("points at the shell for the reason", () => {
    expect(shellSaysWhy).toBe("The shell says why.");
  });
});

describe("the question before a delete", () => {
  it("gives the count, the folder and the first four names", () => {
    const four = ["build", "debug.log", "notes.md", "todo.txt"].map((name) => entry(name));
    expect(questionAbout(four, inApp)).toEqual({
      asks: "Delete 4 entries?",
      where: "in ~/src/app",
      names: ["build", "debug.log", "notes.md", "todo.txt"],
      rest: undefined,
      links: "",
      confirms: "Delete 4 entries",
    });
    expect(questionAbout([...four, entry("x"), entry("y")], inApp)).toMatchObject({
      names: ["build", "debug.log", "notes.md", "todo.txt"],
      rest: "and 2 more",
    });
  });

  it("says what the folders hold", () => {
    const one = { files: 3, folders: 1, bytes: 48_000, whole: true };
    const two = { files: 12, folders: 3, bytes: 1_200_000, whole: true };
    const none = { files: 0, folders: 0, bytes: 0, whole: true };
    expect(foldersHold(1, one)).toBe("The folder holds 3 files in 1 folder, 48 kB.");
    expect(foldersHold(2, two)).toBe("The 2 folders hold 12 files in 3 folders, 1.2 MB.");
    expect(foldersHold(1, none)).toBe("The folder is empty.");
    expect(foldersHold(2, none)).toBe("The 2 folders are empty.");
    expect(foldersHold(2, { ...two, whole: false })).toBe(
      "The 2 folders hold at least 12 files in 3 folders, 1.2 MB. Not all of it could be counted.",
    );
    expect(foldersHold(2, { ...none, whole: false })).toBe(
      "What is in the folders could not be counted.",
    );
    expect(foldersHold(1, { ...none, whole: false })).toBe(
      "What is in the folder could not be counted.",
    );
  });

  it("counts real folders only, and says so while it does", () => {
    const entries = [
      entry("build", { kind: "directory" }),
      entry("current", { kind: "directory", isLink: true }),
    ];
    expect(whatTheFoldersHold(entries, "counting")).toBe("Counting what is in them…");
    expect(isCounting).toBe("Counting what is in them…");
    expect(whatTheFoldersHold(entries, { files: 0, folders: 0, bytes: 0, whole: true })).toBe(
      "The folder is empty.",
    );
    expect(whatTheFoldersHold([entry("a.txt")], undefined)).toBe("");
  });

  it("says that of a link only the link goes", () => {
    expect(onlyTheLinksGo(["current"])).toBe(
      "Of “current” only the link goes. What it points to stays.",
    );
    expect(onlyTheLinksGo(["current", "next"])).toBe(
      "Of the 2 links only the links go. What they point to stays.",
    );
    expect(onlyTheLinksGo([])).toBe("");
  });

  it("does not promise that what a link points to stays when it may be marked too", () => {
    const current = entry("current", { isLink: true });
    const links = (...others: BrowsedEntry[]) => questionAbout([current, ...others], "~").links;
    expect(links()).toBe("Of “current” only the link goes. What it points to stays.");
    expect(links(entry("a.txt"))).toBe(
      "Of “current” only the link goes. What it points to stays, unless it is marked too.",
    );
  });

  it("promises that the folder a link points to stays when no folder is marked", () => {
    const current = entry("current", { kind: "directory", isLink: true });
    const links = (other: BrowsedEntry) => questionAbout([current, other], "~").links;
    expect(links(entry("notes.txt"))).toBe(
      "Of “current” only the link goes. What it points to stays.",
    );
    expect(links(entry("docs", { kind: "directory" }))).toBe(
      "Of “current” only the link goes. What it points to stays, unless it is marked too.",
    );
  });

  it("says which open files stay and which close", () => {
    expect(whatHappensInTheEditor([open("todo.txt", true), open("a"), open("b")])).toBe(
      "“todo.txt” has unsaved text and stays open in the editor. 2 other open files close.",
    );
    expect(whatHappensInTheEditor([open("a"), open("b")])).toBe(
      "2 open files among them close in the editor.",
    );
    expect(whatHappensInTheEditor([open("a")])).toBe(
      "1 open file among them closes in the editor.",
    );
    expect(whatHappensInTheEditor([])).toBe("");
  });

  it("says that there is no undo, and can be answered with no", () => {
    expect(thereIsNoUndo).toBe("There is no undo.");
    expect(keepThemLabel).toBe("Keep them");
  });
});

describe("the bar and the ways in", () => {
  it("have these words", () => {
    expect(markedCount(3)).toBe("3 marked");
    expect(hereLabels).toEqual({ move: "Move here", copy: "Copy here" });
    expect(markMoreLabel).toBe("Move, copy or mark more…");
    expect(manageFilesLabel).toBe("Manage files");
    expect(isStillRunning("Moving", ["a", "b"])).toBe("Still moving 2 entries.");
    expect(changesNeedAShell("laptop")).toBe("Changes need a shell on laptop.");
    expect(newShellLabel).toBe("Start shell");
  });
});

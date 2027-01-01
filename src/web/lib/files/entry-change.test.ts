import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type {
  BrowsedEntry,
  DirectoryReading,
  FolderMeasuring,
  UnopenedReason,
} from "../../../shared/files";
import type { BlockEnd } from "../blocks/block-store.svelte";
import type { OpenFile, WhereNow } from "../text/file-commands";
import {
  EntryChange,
  type EndedChange,
  type FilesInEditor,
  type FolderOfChange,
  type ShellOfChanges,
} from "./entry-change.svelte";

const app = "/home/dev/app";

function entry(name: string, more: Partial<BrowsedEntry> = {}): BrowsedEntry {
  return { name, kind: "file", isLink: false, size: 5, modifiedAt: null, ...more };
}

class FakeShellOfChanges implements ShellOfChanges {
  sessionId: string | undefined = "s1";
  readonly lines: string[] = [];
  readonly folders = new Set<string>();
  readonly files = new Set<string>();
  unread: UnopenedReason | "failed" | undefined;
  takesLines = true;
  end = Promise.withResolvers<BlockEnd | "lost">();
  readonly blocks = { endOf: () => this.end.promise };

  async run(line: string): Promise<string | undefined> {
    this.lines.push(line);
    return this.takesLines ? "b1" : undefined;
  }

  async browse(_targetId: string, path: string): Promise<DirectoryReading> {
    if (this.unread === "failed") throw new Error("the connection was closed");
    if (this.unread) return { opened: false, reason: this.unread };
    if (this.folders.has(path)) return { opened: true, entries: [], truncated: false };
    return { opened: false, reason: this.files.has(path) ? "notADirectory" : "missing" };
  }

  measuring = Promise.withResolvers<FolderMeasuring>();
  measuredPath: string | undefined;

  measureFolder(_targetId: string, path: string): Promise<FolderMeasuring> {
    this.measuredPath = path;
    return this.measuring.promise;
  }

  exits(exitCode: number): void {
    this.end.resolve({ status: "exited", exitCode, signal: null, endedAt: 2 });
  }
}

let shell: FakeShellOfChanges;
let openFiles: Record<string, OpenFile[]>;
let filesInEditor: FilesInEditor;
let followed: { paths: readonly string[]; whereNow: WhereNow } | undefined;
let onEnded: Mock<(ended: EndedChange) => Promise<void>>;
let change: EntryChange;

beforeEach(() => {
  vi.useFakeTimers();
  shell = new FakeShellOfChanges();
  openFiles = {};
  followed = undefined;
  filesInEditor = {
    openAt: async (_, path) => openFiles[path] ?? [],
    whileChanging: async (_, paths, change) => {
      const whereNow = await change();
      followed = { paths, whereNow };
    },
  };
  onEnded = vi.fn(async () => undefined);
  change = new EntryChange(shell, filesInEditor, onEnded);
});

afterEach(() => vi.useRealTimers());

function folder(entries: BrowsedEntry[] = [], showsHidden = false): FolderOfChange {
  return { targetId: "local", sessionId: "s1", path: app, entries, showsHidden };
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

function shownFailure(): string[] {
  const { panel } = change;
  return panel?.shows === "failed" ? [panel.heading, panel.why] : [];
}

async function submit(name: string): Promise<void> {
  change.typed = name;
  void change.submitName();
  await settle();
}

describe("a new folder", () => {
  beforeEach(() => change.askForAFolderName(folder([entry("todo.txt")])));

  it("is made by one line with its whole path, and told about once it is there", async () => {
    await submit(" old notes ");
    expect(shell.lines).toEqual([`mkdir -- '${app}/old notes'`]);
    expect(change.panel).toMatchObject({ shows: "running", doing: "Making", names: ["old notes"] });
    expect(onEnded).not.toHaveBeenCalled();
    shell.folders.add(`${app}/old notes`);
    shell.exits(0);
    await settle();
    expect(onEnded).toHaveBeenCalledWith(
      expect.objectContaining({ says: "Made old notes.", changedName: "old notes" }),
    );
    expect(change.panel).toBeUndefined();
  });

  it("offers its block after two seconds, until it ends", async () => {
    await submit("notes");
    await vi.advanceTimersByTimeAsync(1999);
    expect(change.panel).toMatchObject({ isSlow: false });
    await vi.advanceTimersByTimeAsync(1);
    expect(change.panel).toMatchObject({ isSlow: true, blockId: "b1" });
  });

  it("was not made when the line failed, though something of that name is there", async () => {
    await submit("notes");
    shell.folders.add(`${app}/notes`);
    shell.exits(1);
    await settle();
    expect(shownFailure()).toEqual(["“notes” was not made.", "The shell says why."]);
    expect(change.panel).toMatchObject({ blockId: "b1" });
    expect(onEnded.mock.calls[0]![0].changedName).toBeUndefined();
  });

  it("was not made when the line ended well and nothing is there", async () => {
    await submit("notes");
    shell.exits(0);
    await settle();
    expect(shownFailure()).toEqual(["“notes” was not made.", "The shell says why."]);
  });

  it("takes no name that the listing shows, and runs nothing", async () => {
    await submit("todo.txt");
    expect(change.nameCheck.why).toBe("“todo.txt” is already here. Nothing is overwritten.");
    expect(shell.lines).toEqual([]);
  });

  it("takes no name that only the machine knows is there, and runs nothing", async () => {
    shell.files.add(`${app}/past the listing`);
    await submit("past the listing");
    expect(change.nameCheck).toMatchObject({
      usable: false,
      why: "“past the listing” is already here. Nothing is overwritten.",
    });
    expect(shell.lines).toEqual([]);
    change.typed = "another";
    expect(change.nameCheck.usable).toBe(true);
  });

  it("does not take the name of a file that holds unsaved text", async () => {
    openFiles[`${app}/draft`] = [{ name: "draft", hasUnsavedText: true, isBeingSaved: false }];
    await submit("draft");
    expect(change.nameCheck.why).toBe("“draft” is open with unsaved text. Save or close it first.");
    expect(shell.lines).toEqual([]);
  });

  it("does not start while a file there is being saved", async () => {
    openFiles[`${app}/main.ts`] = [{ name: "main.ts", hasUnsavedText: true, isBeingSaved: true }];
    await submit("main.ts");
    expect(shownFailure()).toEqual([
      "“main.ts” is being saved.",
      "Answer it in the editor, or try again.",
    ]);
    expect(shell.lines).toEqual([]);
  });

  it("runs nothing once another session is the current one", async () => {
    shell.sessionId = "s2";
    await submit("notes");
    expect(shell.lines).toEqual([]);
    expect(shownFailure()).toEqual([
      "The shell did not take the line.",
      "Files shows what is there now.",
    ]);
  });

  it("runs nothing when it is cancelled during the look at the machine", async () => {
    change.typed = "notes";
    void change.submitName();
    expect(change.isLooking).toBe(true);
    change.putAway();
    await settle();
    expect(shell.lines).toEqual([]);
    expect(change.panel).toBeUndefined();
  });

  it("goes on looking for the second name when the look for a cancelled one ends", async () => {
    const looks = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const browse = shell.browse.bind(shell);
    let asked = 0;
    vi.spyOn(shell, "browse").mockImplementation(async (targetId, path) => {
      await looks[asked++]?.promise;
      return browse(targetId, path);
    });
    await submit("notes");
    change.putAway();
    change.askForAFolderName(folder());
    await submit("plans");
    looks[0]!.resolve();
    await settle();
    expect(change.isLooking).toBe(true);
    looks[1]!.resolve();
    await settle();
    expect(shell.lines).toEqual([`mkdir -- ${app}/plans`]);
  });

  it("runs once when it is asked for twice", async () => {
    change.typed = "notes";
    void change.submitName();
    void change.submitName();
    await settle();
    expect(shell.lines).toHaveLength(1);
  });

  it.each([
    [
      "the shell takes no line",
      () => (shell.takesLines = false),
      "The shell did not take the line.",
    ],
    ["the shell is left", () => shell.end.resolve("lost"), "The shell was left before this ended."],
  ])("says so when %s", async (_, happens, heading) => {
    happens();
    await submit("notes");
    expect(shownFailure()).toEqual([heading, "Files shows what is there now."]);
    expect(change.panel).toMatchObject({ blockId: undefined });
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it.each(["notConnected", "failed"] as const)(
    "says so when what is there afterwards cannot be read: %s",
    async (unread) => {
      await submit("notes");
      shell.unread = unread;
      shell.exits(0);
      await settle();
      expect(shownFailure()).toEqual([
        "What is there now could not be read.",
        "Open the folder again.",
      ]);
    },
  );
});

describe("a rename", () => {
  const notes = entry("notes.md");

  beforeEach(() => {
    shell.files.add(`${app}/notes.md`);
    change.askAbout(folder([notes, entry("todo.txt"), entry(".env")]), notes, undefined);
    change.askForANewName();
  });

  function moves(to: string): void {
    shell.files.delete(`${app}/notes.md`);
    shell.files.add(`${app}/${to}`);
  }

  it("starts from the old name, which is not a new one", () => {
    expect(change.typed).toBe("notes.md");
    expect(change.nameCheck).toEqual({ usable: false, name: "notes.md" });
  });

  it("is one line with both whole paths, and told about once the disk shows it", async () => {
    await submit("ideas.md ");
    expect(shell.lines).toEqual([`mv -nT -- ${app}/notes.md ${app}/ideas.md`]);
    expect(change.panel).toMatchObject({
      shows: "running",
      doing: "Renaming",
      names: ["notes.md"],
    });
    moves("ideas.md");
    shell.exits(0);
    await settle();
    expect(onEnded).toHaveBeenCalledWith(
      expect.objectContaining({
        says: "Renamed notes.md to ideas.md.",
        changedName: "ideas.md",
      }),
    );
    expect(change.panel).toBeUndefined();
  });

  it("takes the open files along, those of a folder too", async () => {
    const src = entry("src", { kind: "directory" });
    shell.folders.add(`${app}/src`);
    change.askAbout(folder([src]), src, undefined);
    change.askForANewName();
    await submit("lib");
    shell.folders.delete(`${app}/src`);
    shell.folders.add(`${app}/lib`);
    shell.exits(0);
    await settle();
    expect(followed?.paths).toEqual([`${app}/src`]);
    expect(await followed?.whereNow(`${app}/src`)).toEqual({ path: `${app}/lib` });
    expect(await followed?.whereNow(`${app}/src/a/b.ts`)).toEqual({ path: `${app}/lib/a/b.ts` });
  });

  it("failed when the line ended well and the old name is still there", async () => {
    await submit("ideas.md");
    shell.exits(0);
    await settle();
    expect(shownFailure()).toEqual(["notes.md keeps its name.", "The shell says why."]);
    expect(change.panel).toMatchObject({ blockId: "b1" });
    expect(await followed?.whereNow(`${app}/notes.md`)).toEqual({ path: `${app}/notes.md` });
  });

  it("failed when the name was taken meanwhile, though the line ended well", async () => {
    await submit("ideas.md");
    shell.files.add(`${app}/ideas.md`);
    shell.exits(0);
    await settle();
    expect(shownFailure()).toEqual(["“ideas.md” is already here.", "Nothing was renamed."]);
  });

  it("worked when the disk shows it, though the shell was left", async () => {
    await submit("ideas.md");
    moves("ideas.md");
    shell.end.resolve("lost");
    await settle();
    expect(onEnded.mock.calls[0]![0].says).toBe("Renamed notes.md to ideas.md.");
  });

  it("says so when the entry went away meanwhile", async () => {
    await submit("ideas.md");
    shell.files.delete(`${app}/notes.md`);
    shell.exits(1);
    await settle();
    expect(shownFailure()).toEqual([
      "notes.md is no longer here.",
      "Files shows what is there now.",
    ]);
  });

  it("does not take a name past the 5000 listed, and runs nothing", async () => {
    shell.files.add(`${app}/zzz.txt`);
    await submit("zzz.txt");
    expect(change.nameCheck).toMatchObject({
      usable: false,
      why: "“zzz.txt” is already here. Nothing is overwritten.",
    });
    expect(shell.lines).toEqual([]);
  });

  it("does not start while the file is being saved under another name", async () => {
    openFiles[`${app}/notes.md`] = [{ name: "notes.md", hasUnsavedText: true, isBeingSaved: true }];
    await submit("ideas.md");
    expect(shownFailure()).toEqual([
      "“notes.md” is being saved.",
      "Answer it in the editor, or try again.",
    ]);
    expect(shell.lines).toEqual([]);
  });

  it("starts though the file has unsaved text", async () => {
    openFiles[`${app}/notes.md`] = [
      { name: "notes.md", hasUnsavedText: true, isBeingSaved: false },
    ];
    await submit("ideas.md");
    expect(shell.lines).toHaveLength(1);
  });

  it("runs nothing once another session is the current one", async () => {
    shell.sessionId = "s2";
    await submit("ideas.md");
    expect(shell.lines).toEqual([]);
    expect(shownFailure()[0]).toBe("The shell did not take the line.");
  });

  it("is not offered for an entry that is left to the shell", () => {
    const why = "Entries right under / are left to the shell.";
    change.putAway();
    change.askAbout(folder([notes]), notes, why);
    change.askForANewName();
    expect(change.panel).toMatchObject({ shows: "actions", whyNot: why });
  });
});

describe("a delete", () => {
  const build = entry("build", { kind: "directory" });
  const notes = entry("notes.md");
  const counted: FolderMeasuring = {
    measured: true,
    files: 3,
    folders: 1,
    bytes: 9,
    whole: true,
  };

  beforeEach(() => {
    shell.folders.add(`${app}/build`);
    shell.files.add(`${app}/notes.md`);
  });

  async function askToDelete(asked: BrowsedEntry): Promise<void> {
    change.askAbout(folder([build, notes]), asked, undefined);
    change.askWhetherToDelete();
    await settle();
  }

  async function confirm(): Promise<void> {
    void change.confirmDelete();
    await settle();
  }

  it("waits for the count of a folder, and runs nothing until it is in", async () => {
    await askToDelete(build);
    expect(shell.measuredPath).toBe(`${app}/build`);
    expect(change.panel).toMatchObject({ shows: "question", holds: "counting" });
    expect(change.isQuestionComplete).toBe(false);
    await confirm();
    expect(shell.lines).toEqual([]);
    shell.measuring.resolve(counted);
    await settle();
    expect(change.panel).toMatchObject({ holds: counted });
    expect(change.isQuestionComplete).toBe(true);
  });

  it("can go on when the count did not come", async () => {
    await askToDelete(build);
    shell.measuring.reject(new Error("the server did not answer in time"));
    await settle();
    expect(change.panel).toMatchObject({ holds: { measured: false } });
    expect(change.isQuestionComplete).toBe(true);
  });

  it("counts nothing in a file or behind a link", async () => {
    await askToDelete(notes);
    expect(change.isQuestionComplete).toBe(true);
    change.putAway();
    await askToDelete({ ...build, isLink: true });
    expect(change.isQuestionComplete).toBe(true);
    expect(shell.measuredPath).toBeUndefined();
  });

  it("puts a late count under no other question", async () => {
    await askToDelete(build);
    change.putAway();
    await askToDelete(notes);
    shell.measuring.resolve(counted);
    await settle();
    expect(change.panel).toMatchObject({ entry: notes, holds: undefined });
  });

  it("is one line with the whole path, and told about once nothing is there", async () => {
    await askToDelete(build);
    shell.measuring.resolve(counted);
    await settle();
    await confirm();
    expect(shell.lines).toEqual([`rm -rf -- ${app}/build`]);
    expect(change.panel).toMatchObject({ shows: "running", doing: "Deleting", names: ["build"] });
    shell.folders.clear();
    shell.exits(0);
    await settle();
    expect(onEnded).toHaveBeenCalledWith(expect.objectContaining({ says: "Deleted build." }));
    expect(onEnded.mock.calls[0]![0].changedName).toBeUndefined();
    expect(change.panel).toBeUndefined();
    expect(await followed?.whereNow(`${app}/build/a.ts`)).toBe("gone");
  });

  it("runs once when it is asked for twice", async () => {
    await askToDelete(notes);
    void change.confirmDelete();
    await confirm();
    expect(shell.lines).toEqual([`rm -f -- ${app}/notes.md`]);
  });

  it("runs nothing when the entry is kept", async () => {
    await askToDelete(notes);
    void change.confirmDelete();
    change.putAway();
    await settle();
    await confirm();
    expect(shell.lines).toEqual([]);
  });

  it("that stopped half way closes only the open files that are gone", async () => {
    shell.files.add(`${app}/build/kept.ts`);
    await askToDelete(build);
    shell.measuring.resolve(counted);
    await settle();
    await confirm();
    shell.exits(130);
    await settle();
    expect(shownFailure()).toEqual([
      "build is still here.",
      "The delete did not finish. Some of what was in it may be gone.",
    ]);
    expect(change.panel).toMatchObject({ blockId: "b1" });
    const { whereNow } = followed!;
    expect(await whereNow(`${app}/build/gone.ts`)).toBe("gone");
    expect(await whereNow(`${app}/build/kept.ts`)).toEqual({ path: `${app}/build/kept.ts` });
    shell.unread = "notConnected";
    expect(await whereNow(`${app}/build/gone.ts`)).toEqual({ path: `${app}/build/gone.ts` });
  });

  it.each([
    ["a file", notes, "notes.md is still here."],
    ["a link to a folder", { ...build, isLink: true }, "build is still here."],
  ])("failed when %s is still there, whatever the exit code", async (_, asked, heading) => {
    await askToDelete(asked);
    await confirm();
    shell.exits(0);
    await settle();
    expect(shownFailure()).toEqual([heading, "The shell says why."]);
  });

  it("does not start while a file in it is being saved", async () => {
    await askToDelete(build);
    shell.measuring.resolve(counted);
    await settle();
    openFiles[`${app}/build`] = [{ name: "main.ts", hasUnsavedText: true, isBeingSaved: true }];
    await confirm();
    expect(shownFailure()).toEqual([
      "“main.ts” is being saved.",
      "Answer it in the editor, or try again.",
    ]);
    expect(shell.lines).toEqual([]);
  });

  it("runs nothing once another session is the current one", async () => {
    await askToDelete(notes);
    shell.sessionId = "s2";
    await confirm();
    expect(shell.lines).toEqual([]);
    expect(shownFailure()).toEqual([
      "The shell did not take the line.",
      "Files shows what is there now.",
    ]);
    expect(await followed?.whereNow(`${app}/notes.md`)).toEqual({ path: `${app}/notes.md` });
  });

  it("is not offered for an entry that is left to the shell", () => {
    change.askAbout(folder([build]), build, "Your home folder is in here.");
    change.askWhetherToDelete();
    expect(change.panel).toMatchObject({ shows: "actions" });
    expect(shell.measuredPath).toBeUndefined();
  });
});

describe("a change whose panel is put away", () => {
  beforeEach(async () => {
    change.askForAFolderName(folder());
    await submit("notes");
    change.putAway();
  });

  it("goes on, and lets no second one start", async () => {
    expect(change.panel).toBeUndefined();
    change.askForAFolderName(folder());
    expect(change.panel).toMatchObject({ shows: "running", names: ["notes"] });
    shell.folders.add(`${app}/notes`);
    shell.exits(0);
    await settle();
    expect(change.panel).toBeUndefined();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("comes back to say that it failed", async () => {
    shell.exits(1);
    await settle();
    expect(shownFailure()[0]).toBe("“notes” was not made.");
  });
});

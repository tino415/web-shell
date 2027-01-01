import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { BrowsedEntry } from "../../../shared/files";
import { maxLineLength } from "../../../shared/line-limit";
import type { Editor } from "../kernel/contract";
import { filesOnTargets } from "../shell/files-on-targets";
import { createFakeEditor } from "../text/fake-editor";
import { createFakeMachine } from "../text/fake-machine";
import { findFile, openFilesAt, saveBuffer, whileChangingOnDisk } from "../text/file-commands";
import { currentTextTarget } from "../text/target";
import { textContentOf } from "../text/text-buffers";
import { EntryChange, type EndedChange } from "./entry-change.svelte";
import { FakeShellOnDisk, file, folder } from "./fake-disk.svelte";
import type { ArrivedEntries } from "./change-outcome";
import type { FolderToPutIn, MarkedEntries } from "./several-entries";
import { whatHappensInTheEditor, whatTheFoldersHold } from "./several-sentences";

const app = "/home/dev/app";
const docs: FolderToPutIn = { path: "/home/dev/docs", showsHidden: false };

const build = folder("build");
const notes = file("notes.txt");
const todo = file("todo.txt");

let shell: FakeShellOnDisk;
let editor: Editor;
let machine: ReturnType<typeof createFakeMachine>;
let shellDirectories: string[];
let onEnded: Mock<(ended: EndedChange) => Promise<void>>;
let onReportRead: Mock<(stayed: ArrivedEntries) => void>;
let change: EntryChange;

beforeEach(() => {
  vi.useFakeTimers();
  shell = new FakeShellOnDisk();
  shell.disk.holds(app, [build, notes, todo]);
  shell.disk.holds(`${app}/build`, [file("out.txt"), file("log.txt")]);
  shell.disk.holds(docs.path, []);
  shellDirectories = [];
  ({ editor } = createFakeEditor());
  machine = createFakeMachine();
  machine.answer("/api/files/read", (request) => {
    const { path } = request as { path: string };
    return { path, text: path, modifiedMs: 1 };
  });
  const filesInEditor = filesOnTargets({
    nameOf: (_, path) => path,
    openFilesAt: async (path) => openFilesAt(editor, path),
    whileChangingOnDisk: (paths, changing) => whileChangingOnDisk(editor, paths, changing),
  });
  onEnded = vi.fn(async () => undefined);
  onReportRead = vi.fn();
  change = new EntryChange(shell, filesInEditor, onEnded, onReportRead);
});

afterEach(() => vi.useRealTimers());

function marked(...entries: BrowsedEntry[]): MarkedEntries {
  const inUse = () => ({ home: "/home/dev", shellDirectories });
  return { targetId: "local", sessionId: "s1", folder: app, entries, inUse };
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

async function startMoving(...entries: BrowsedEntry[]): Promise<void> {
  void change.moveInto(marked(...entries), docs);
  await settle();
}

async function startCopying(...entries: BrowsedEntry[]): Promise<void> {
  void change.copyInto(marked(...entries), docs);
  await settle();
}

async function startDeleting(...entries: BrowsedEntry[]): Promise<void> {
  change.askWhetherToDeleteSeveral(marked(...entries));
  await settle();
  void change.confirmDelete();
  await settle();
}

async function endWith(exitCode: number): Promise<void> {
  shell.exits(exitCode);
  await settle();
}

async function openWith(path: string, unsavedText?: string): Promise<void> {
  await findFile({ editor, machine: machine.machine }, path);
  if (unsavedText !== undefined) currentTextTarget(editor).text.replaceAll(unsavedText);
}

function openPaths(): (string | undefined)[] {
  return editor.buffers.map(({ path }) => path).sort();
}

function textAt(path: string): string | undefined {
  const buffer = editor.bufferVisiting(path);
  return buffer && textContentOf(buffer)?.text();
}

describe("a move of three entries", () => {
  it("is one line, and is done once the disk shows them in the new folder", async () => {
    await startMoving(build, notes, todo);
    expect(shell.lines).toEqual([
      `mv -n -t ${docs.path} -- ${app}/build ${app}/notes.txt ${app}/todo.txt`,
    ]);
    expect(change.panel).toMatchObject({ shows: "running", doing: "Moving" });
    for (const { name } of [build, notes, todo]) shell.disk.move(name, app, docs.path);
    await endWith(1);
    expect(change.panel).toBeUndefined();
    expect(onEnded).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        folder: expect.objectContaining({ path: docs.path }),
        says: "Moved 3 entries to ~/docs.",
        arrived: { folder: docs.path, names: ["build", "notes.txt", "todo.txt"] },
      }),
    );
  });

  it("names the one that stayed, and the open files follow each entry on its own", async () => {
    await openWith(`${app}/build/out.txt`, "edited");
    await openWith(`${app}/todo.txt`);
    await startMoving(build, notes, todo);
    shell.disk.move("build", app, docs.path);
    shell.disk.move("notes.txt", app, docs.path);
    await endWith(0);
    expect(change.panel).toMatchObject({
      shows: "report",
      heading: "Moved 2 of 3.",
      lines: ["todo.txt is still in ~/app."],
      why: "The shell says why.",
      blockId: "b1",
    });
    expect(openPaths()).toEqual([`${app}/todo.txt`, `${docs.path}/build/out.txt`]);
    expect(textAt(`${docs.path}/build/out.txt`)).toBe("edited");
    change.putAway();
    expect(onReportRead).toHaveBeenCalledWith({ folder: app, names: ["todo.txt"] });
  });

  it("is judged by the disk when its shell is left", async () => {
    await openWith(`${app}/build/out.txt`);
    await startMoving(build, notes, todo);
    shell.disk.move("build", app, docs.path);
    shell.isLeft();
    await settle();
    expect(change.panel).toMatchObject({
      shows: "report",
      heading: "Moved 1 of 3.",
      why: "The shell was left before this ended.",
    });
    expect(openPaths()).toEqual([`${docs.path}/build/out.txt`]);
  });

  it("closes a file open unchanged where an entry arrives", async () => {
    await openWith(`${docs.path}/notes.txt`);
    await startMoving(notes);
    shell.disk.move("notes.txt", app, docs.path);
    await endWith(0);
    expect(openPaths()).toEqual([]);
  });

  it("looks up an open file whose entry is in both folders", async () => {
    await openWith(`${app}/build/out.txt`);
    await openWith(`${app}/build/log.txt`);
    await startMoving(build);
    shell.disk.put(docs.path, build);
    shell.disk.remove(`${app}/build`, "out.txt");
    await endWith(1);
    expect(change.panel).toMatchObject({ lines: ["build is in both folders."] });
    expect(openPaths()).toEqual([`${app}/build/log.txt`]);
  });

  it("asks for one name at a time beyond the end of a cut listing", async () => {
    shell.disk.put(docs.path, file("a.txt"));
    shell.disk.put(docs.path, file("b.txt"));
    shell.disk.listsAtMost = 1;
    const browse = shell.browse.bind(shell);
    let [asked, mostAtOnce] = [0, 0];
    shell.browse = async (targetId, path) => {
      mostAtOnce = Math.max(mostAtOnce, ++asked);
      await Promise.resolve();
      return browse(targetId, path).finally(() => asked--);
    };
    await startMoving(build, notes, todo);
    await settle();
    expect(shell.lines).toHaveLength(1);
    expect(mostAtOnce).toBe(1);
  });

  it("moves nothing when the shell does not take the line", async () => {
    shell.takesLines = false;
    await startMoving(build, notes);
    expect(shownFailure()).toBe("The shell did not take the line.");
  });

  it("runs no line in another shell than the one the folder was read for", async () => {
    shell.sessionId = "s2";
    await startMoving(build, notes);
    expect(shell.lines).toEqual([]);
    expect(shownFailure()).toBe("The shell did not take the line.");
  });
});

describe("a move that is refused on the tap", () => {
  afterEach(() => {
    expect(shell.lines).toEqual([]);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("finds a name taken since the folder was read", async () => {
    shell.disk.put(docs.path, file("notes.txt"));
    await startMoving(build, notes);
    expect(shownFailure()).toBe("“notes.txt” is already here. Nothing is overwritten.");
  });

  it("finds a hidden name taken, which the list does not show", async () => {
    shell.disk.put(app, file(".env"));
    shell.disk.put(docs.path, file(".env"));
    await startMoving(file(".env"));
    expect(shownFailure()).toBe(
      "“.env” is already here, among the hidden ones. Nothing is overwritten.",
    );
  });

  it("finds a name taken beyond the end of a cut listing", async () => {
    shell.disk.put(docs.path, file("a.txt"));
    shell.disk.put(docs.path, file("notes.txt"));
    shell.disk.listsAtMost = 1;
    await startMoving(notes);
    expect(shownFailure()).toBe("“notes.txt” is already here. Nothing is overwritten.");
  });

  it("does not trust a link that is beyond the end of a cut listing", async () => {
    const link = file("zlink", { isLink: true });
    shell.disk.put(app, file("zlink"));
    shell.disk.listsAtMost = 1;
    await startMoving(link);
    expect(shownFailure()).toBe("zlink is no longer here.");
    expect(shell.lines).toEqual([]);
  });

  it("finds a marked entry gone", async () => {
    shell.disk.remove(app, "notes.txt");
    await startMoving(build, notes);
    expect(shownFailure()).toBe("notes.txt is no longer here.");
  });

  it("finds a marked link that became a folder", async () => {
    const link = file("current", { isLink: true });
    shell.disk.put(app, folder("current"));
    await startMoving(link, notes);
    expect(shownFailure()).toBe("current is no longer here.");
  });

  it("finds a shell that entered a marked folder", async () => {
    shellDirectories = [`${app}/build/deep`];
    await startMoving(build, notes);
    expect(shownFailure()).toBe("A shell is in this folder. Leave it with cd first.");
  });

  it("finds a file open with unsaved text where an entry would arrive", async () => {
    await openWith(`${docs.path}/notes.txt`, "edited");
    await startMoving(notes);
    expect(shownFailure()).toBe("“notes.txt” is open with unsaved text. Save or close it first.");
    expect(textAt(`${docs.path}/notes.txt`)).toBe("edited");
  });

  it("finds a file among them that is being saved", async () => {
    await openWith(`${app}/build/out.txt`, "edited");
    machine.answer("/api/files/write", () => new Promise(() => undefined));
    void saveBuffer({ editor, machine: machine.machine }, currentTextTarget(editor));
    await settle();
    await startMoving(build, notes);
    expect(shownFailure()).toBe("“out.txt” is being saved.");
  });

  it("finds more entries than one line can name", async () => {
    const many = Array.from({ length: 400 }, (_, index) => file(`${index}-${"x".repeat(200)}`));
    for (const entry of many) shell.disk.put(app, entry);
    expect(many.reduce((length, { name }) => length + name.length, 0)).toBeGreaterThan(
      maxLineLength,
    );
    await startMoving(...many);
    expect(shownFailure()).toBe("Too many entries for one line. Mark fewer.");
  });

  it("does not go ahead when the disk cannot be read", async () => {
    shell.disk.unopened.set(docs.path, "notConnected");
    await startMoving(notes);
    expect(shownFailure()).toBe("What is there now could not be read.");
  });
});

describe("a copy", () => {
  it("is done once the line ended well and every name is there, and moves no open file", async () => {
    await openWith(`${app}/notes.txt`);
    await startCopying(build, notes);
    expect(shell.lines).toEqual([`cp -a -n -t ${docs.path} -- ${app}/build ${app}/notes.txt`]);
    shell.disk.put(docs.path, build);
    shell.disk.put(docs.path, notes);
    await endWith(0);
    expect(change.panel).toBeUndefined();
    expect(onEnded.mock.calls[0]![0].says).toBe("Copied 2 entries to ~/docs.");
    expect(openPaths()).toEqual([`${app}/notes.txt`]);
  });

  it("is not done when the line failed inside a folder that is there", async () => {
    await startCopying(build, notes);
    shell.disk.put(docs.path, build);
    shell.disk.put(docs.path, notes);
    await endWith(1);
    expect(change.panel).toMatchObject({
      shows: "report",
      heading: "The copy did not finish.",
      lines: ["Some of what the folders hold may be missing in ~/docs."],
      stayed: { folder: app, names: ["build", "notes.txt"] },
    });
  });
});

describe("a delete of several", () => {
  it("is asked once and runs one line, with the recursive switch for the folder alone", async () => {
    shell.counts.set(`${app}/build`, countOf(2));
    await startDeleting(build, notes);
    expect(shell.lines).toEqual([`rm -f -- ${app}/notes.txt; rm -rf -- ${app}/build`]);
    shell.disk.remove(app, "build");
    shell.disk.remove(app, "notes.txt");
    await endWith(0);
    expect(onEnded.mock.calls[0]![0].says).toBe("Deleted 2 entries.");
    expect(change.panel).toBeUndefined();
  });

  it("looks up each open file of a folder it left half", async () => {
    shell.counts.set(`${app}/build`, countOf(2));
    await openWith(`${app}/build/out.txt`);
    await openWith(`${app}/build/log.txt`);
    await startDeleting(build, notes);
    shell.disk.remove(app, "notes.txt");
    shell.disk.remove(`${app}/build`, "out.txt");
    await endWith(1);
    expect(change.panel).toMatchObject({
      heading: "Deleted 1 of 2.",
      lines: ["build is still here. Some of what was in it may be gone."],
      stayed: { folder: app, names: ["build"] },
    });
    expect(openPaths()).toEqual([`${app}/build/log.txt`]);
  });

  it("runs the last checks on the red button too", async () => {
    change.askWhetherToDeleteSeveral(marked(notes, todo));
    await settle();
    shell.disk.put(app, folder("todo.txt"));
    void change.confirmDelete();
    await settle();
    expect(shownFailure()).toBe("todo.txt is no longer here.");
    expect(shell.lines).toEqual([]);
  });

  it("says which open files close and which stay with unsaved text", async () => {
    await openWith(`${app}/notes.txt`);
    await openWith(`${app}/todo.txt`, "edited");
    change.askWhetherToDeleteSeveral(marked(notes, todo));
    await settle();
    const { panel } = change;
    expect(panel?.shows === "severalQuestion" && whatHappensInTheEditor(panel.open!)).toBe(
      "“todo.txt” has unsaved text and stays open in the editor. 1 other open file closes.",
    );
  });

  it("is asked again when unsaved text it promised to keep open was saved meanwhile", async () => {
    await openWith(`${app}/todo.txt`, "edited");
    change.askWhetherToDeleteSeveral(marked(notes, todo));
    await settle();
    machine.answer("/api/files/write", () => ({ path: `${app}/todo.txt`, modifiedMs: 2 }));
    await saveBuffer({ editor, machine: machine.machine }, currentTextTarget(editor));
    void change.confirmDelete();
    await settle();
    expect(shell.lines).toEqual([]);
    const { panel } = change;
    expect(panel?.shows === "severalQuestion" && whatHappensInTheEditor(panel.open!)).toBe(
      "1 open file among them closes in the editor.",
    );
    void change.confirmDelete();
    await settle();
    expect(shell.lines).toHaveLength(1);
  });

  it("waits five seconds in all for the counts, and then says at least", async () => {
    const docsFolder = folder("other");
    shell.disk.put(app, docsFolder);
    shell.counts.set(`${app}/build`, countOf(2));
    const late = Promise.withResolvers<Awaited<ReturnType<typeof countOf>>>();
    shell.counts.set(`${app}/other`, late.promise);
    change.askWhetherToDeleteSeveral(marked(build, docsFolder));
    await vi.advanceTimersByTimeAsync(4999);
    expect(held()).toBe("Counting what is in them…");
    expect(change.isQuestionComplete).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const atLeast = "The 2 folders hold at least 2 files, 10 B. Not all of it could be counted.";
    expect(held()).toBe(atLeast);
    expect(change.isQuestionComplete).toBe(true);
    late.resolve(await countOf(40));
    await settle();
    expect(held()).toBe(atLeast);
  });

  it("deletes nothing while it still counts", async () => {
    await startDeleting(build, notes);
    expect(shell.lines).toEqual([]);
    change.putAway();
    expect(change.panel).toBeUndefined();
  });
});

async function countOf(files: number) {
  return { measured: true, files, folders: 0, bytes: files * 5, whole: true } as const;
}

function held(): string | undefined {
  const { panel } = change;
  if (panel?.shows !== "severalQuestion") return undefined;
  return whatTheFoldersHold(panel.marked.entries, panel.holds);
}

function shownFailure(): string | undefined {
  return change.panel?.shows === "failed" ? change.panel.heading : undefined;
}

describe("a second change", () => {
  it("does not start while one runs", async () => {
    await startMoving(notes);
    await startMoving(todo);
    await startCopying(build);
    expect(shell.lines).toHaveLength(1);
  });
});

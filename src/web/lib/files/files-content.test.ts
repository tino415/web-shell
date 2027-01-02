import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowsedEntry } from "../../../shared/files";
import { file, folder } from "./fake-disk.svelte";
import { FilesOnAFakeDisk } from "./files-on-a-fake-disk";

const app = "/home/dev/app";
const docs = "/home/dev/docs";

const build = folder("build");
const notes = file("notes.txt");
const todo = file("todo.txt");

const openInEditor = vi.fn(async () => true);
const showBlock = vi.fn();
const onChanged = vi.fn();

let on: FilesOnAFakeDisk;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  on = new FilesOnAFakeDisk({ openInEditor, showBlock, onChanged });
  const { disk } = on.shell;
  disk.holds("/home/dev", [folder("app"), folder("docs")]);
  disk.holds(app, [build, notes, todo, file(".env")]);
  disk.holds(docs, [file("old.txt")]);
  await on.install();
  on.manage({ show: "thisFolder", targetId: "local", path: app });
  await settle();
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

async function walkTo(path: string): Promise<void> {
  void on.files.explorer.show(path);
  await settle();
}

function mark(...entries: BrowsedEntry[]): void {
  for (const { name } of entries) on.files.toggle(rowNamed(name));
}

function rowNamed(name: string): BrowsedEntry {
  return on.files.explorer.entries.find((entry) => entry.name === name)!;
}

async function moveHere(): Promise<void> {
  void on.files.putHere();
  await settle();
}

async function endWith(exitCode: number): Promise<void> {
  on.shell.exits(exitCode);
  await settle();
}

function arrivedRows(): string[] {
  const { files } = on;
  return files.explorer.entries
    .filter((entry) => files.hasArrived(entry))
    .map((entry) => entry.name);
}

describe("the buffer of a machine's files", () => {
  it("is named after the machine, with files-mode", () => {
    expect(on.buffer.name).toBe("*files* laptop");
    expect(on.buffer.mode).toBe("files-mode");
  });

  it("has the folder a walk went into as its directory", async () => {
    expect(on.buffer.directory).toBe(app);
    on.files.tap(rowNamed("build"));
    await settle();
    expect(on.buffer.directory).toBe(`${app}/build`);
  });

  it("is one for each machine, and a folder that is asked for drops its marks", async () => {
    const { buffer } = on;
    mark(notes, todo);
    on.manage({ show: "thisFolder", targetId: "local", path: docs });
    await settle();
    expect(on.editor.buffers).toEqual([buffer]);
    expect(on.files.explorer.path).toBe(docs);
    expect(on.files.marks).toEqual([]);
  });

  it("is shown as it was left when no folder is named", async () => {
    mark(notes, todo);
    on.manage({ show: "whatIsThere", targetId: "local", folderWhenThereIsNone: docs });
    await settle();
    expect(on.files.explorer.path).toBe(app);
    expect(on.files.marks).toEqual(["notes.txt", "todo.txt"]);
  });

  it("reads its folder again when it comes back, and keeps the marks", async () => {
    mark(notes, todo);
    on.shell.disk.remove(app, "todo.txt");
    on.shell.disk.put(app, file("new.txt"));
    on.manage({ show: "whatIsThere", targetId: "local", folderWhenThereIsNone: docs });
    await settle();
    expect(rowNamed("new.txt")).toBeDefined();
    expect(on.files.marks).toEqual(["notes.txt"]);
  });

  it("opens on the folder on screen when there was none", async () => {
    on.editor.kill(on.buffer);
    on.manage({ show: "whatIsThere", targetId: "local", folderWhenThereIsNone: docs });
    await settle();
    expect(on.files.explorer.path).toBe(docs);
  });

  it("marks the entry a way in names, with the Hidden choice it brings", async () => {
    on.manage({
      show: "thisFolder",
      targetId: "local",
      path: app,
      showsHidden: true,
      marked: ".env",
    });
    await settle();
    expect(on.files.explorer.showsHidden).toBe(true);
    expect(on.files.marks).toEqual([".env"]);
  });

  it("keeps its folder and its change while a change runs", async () => {
    mark(notes);
    on.files.carry("move");
    await walkTo(docs);
    await moveHere();
    on.manage({ show: "thisFolder", targetId: "local", path: app });
    await settle();
    expect(on.files.explorer.path).toBe(docs);
  });

  it("is saved as its machine and folder alone, and restored on them with nothing marked", async () => {
    mark(notes);
    const saved = on.kindOfBuffer().saved!(on.buffer);
    expect(saved).toEqual({ targetId: "local", folder: app });
    on.editor.kill(on.buffer);
    const restored = (await on.kindOfBuffer().restore!(saved))!;
    on.editor.show(restored);
    await settle();
    expect(on.files.explorer.path).toBe(app);
    expect(on.files.marks).toEqual([]);
  });
});

describe("a restore that comes late", () => {
  it("leaves the folder and the marks of a buffer that is open already", async () => {
    mark(notes);
    await on.kindOfBuffer().restore!({ targetId: "local", folder: docs });
    await settle();
    expect(on.files.explorer.path).toBe(app);
    expect(on.files.marks).toEqual(["notes.txt"]);
  });
});

describe("marking", () => {
  it("outlasts a refresh that could not read the folder", async () => {
    mark(notes, todo);
    on.shell.disk.unopened.set(app, "notConnected");
    await on.files.refresh();
    on.shell.disk.unopened.clear();
    await on.files.refresh();
    await settle();
    expect(on.files.marks).toEqual(["notes.txt", "todo.txt"]);
  });

  it("goes on with a tap anywhere on a row once something is marked", () => {
    mark(notes);
    on.files.tap(rowNamed("build"));
    expect(on.files.state).toBe("marking");
    expect(on.files.marks).toEqual(["build", "notes.txt"]);
    on.files.tap(rowNamed("build"));
    on.files.tap(rowNamed("notes.txt"));
    expect(on.files.state).toBe("browsing");
  });

  it("is refused for a folder a shell is in, with the reason", () => {
    on.shell.sessions = [{ ...on.shell.sessions[0]!, cwd: `${app}/build` }];
    mark(build);
    expect(on.files.marks).toEqual([]);
    expect(on.files.said).toEqual({
      words: "A shell is in this folder. Leave it with cd first.",
      isWhyNot: true,
    });
  });

  it("of all leaves out the locked ones and what the filter holds back", () => {
    on.shell.sessions = [{ ...on.shell.sessions[0]!, cwd: `${app}/build` }];
    on.files.markAll();
    expect(on.files.marks).toEqual(["notes.txt", "todo.txt"]);
    on.files.clearMarks();
    on.files.explorer.toggleNameFilter();
    on.files.explorer.nameFilter = "note";
    on.files.markAll();
    expect(on.files.marks).toEqual(["notes.txt"]);
  });

  it("of all reaches the rows past the first 300", async () => {
    const many = Array.from({ length: 320 }, (_, index) => file(`${index}.txt`));
    on.shell.disk.holds(docs, many);
    await walkTo(docs);
    on.files.markAll();
    expect(on.files.marks).toHaveLength(320);
  });

  it("draws every marked row again when new names push one past the first 300", async () => {
    const many = Array.from({ length: 300 }, (_, index) => file(`b${1000 + index}.txt`));
    on.shell.disk.holds(docs, many);
    await walkTo(docs);
    mark(many[299]!);
    on.shell.disk.put(docs, file("a.txt"));
    await on.files.refresh();
    const { listing } = on.files.explorer;
    const drawn = listing.shows === "entries" ? listing.rows.map(({ name }) => name) : [];
    expect(on.files.marks).toEqual(["b1299.txt"]);
    expect(drawn).toContain("b1299.txt");
  });

  it("is dropped by a walk", async () => {
    mark(notes);
    await walkTo(docs);
    await walkTo(app);
    expect(on.files.marks).toEqual([]);
  });

  it("keeps an entry that is gone out of the marks once the folder is read again", async () => {
    mark(notes, todo);
    on.shell.disk.remove(app, "notes.txt");
    on.shell.disk.put(app, folder("todo.txt"));
    await on.files.refresh();
    expect(on.files.marks).toEqual([]);
  });
});

describe("carrying", () => {
  beforeEach(() => {
    mark(build, notes);
    on.files.carry("move");
  });

  it("sets aside files and the carried entries, which a tap does not open", async () => {
    await walkTo("/home/dev");
    await walkTo(app);
    const { files } = on;
    const asides = files.explorer.entries.map((entry) => [entry.name, files.isSetAside(entry)]);
    expect(Object.fromEntries(asides)).toEqual({
      build: true,
      "notes.txt": true,
      "todo.txt": true,
      ".env": true,
    });
    files.tap(rowNamed("todo.txt"));
    files.tap(rowNamed("build"));
    await settle();
    expect(openInEditor).not.toHaveBeenCalled();
    expect(files.explorer.path).toBe(app);
  });

  it("is refused where the entries are, and where a name is taken", async () => {
    expect(on.files.canPutHere).toBe(false);
    expect(on.files.said.words).toBe("They are in this folder already.");
    on.shell.disk.put(docs, file("notes.txt"));
    await walkTo(docs);
    expect(on.files.canPutHere).toBe(false);
    expect(on.files.said.words).toBe("“notes.txt” is already here. Nothing is overwritten.");
  });

  it("is not offered over Places", async () => {
    await walkTo(docs);
    expect(on.files.canPutHere).toBe(true);
    on.files.explorer.togglePlaces();
    expect(on.files.canPutHere).toBe(false);
  });

  it("back gives the marks at once where it began", () => {
    void on.files.putBack();
    expect(on.files.state).toBe("marking");
    expect(on.files.marks).toEqual(["build", "notes.txt"]);
  });

  it("back from another folder walks to where they are, marked from the first moment", async () => {
    await walkTo(docs);
    void on.files.putBack();
    expect(on.files.state).toBe("marking");
    await settle();
    expect(on.files.explorer.path).toBe(app);
    expect(on.files.marks).toEqual(["build", "notes.txt"]);
  });

  it("ends in the folder they went to, with what arrived under the stripe", async () => {
    await walkTo(docs);
    await moveHere();
    expect(on.files.isHeld).toBe(true);
    expect(on.shell.lines).toEqual([`mv -n -t ${docs} -- ${app}/build ${app}/notes.txt`]);
    on.shell.disk.move("build", app, docs);
    on.shell.disk.move("notes.txt", app, docs);
    await endWith(0);
    expect(on.files.state).toBe("browsing");
    expect(on.files.said.words).toBe("Moved 2 entries to ~/docs.");
    expect(arrivedRows()).toEqual(["build", "notes.txt"]);
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("does not run twice for two taps", async () => {
    await walkTo(docs);
    void on.files.putHere();
    void on.files.putHere();
    await settle();
    expect(on.shell.lines).toHaveLength(1);
  });

  it("reports what stayed, and has it marked where it is after Close", async () => {
    await walkTo(docs);
    await moveHere();
    on.shell.disk.move("build", app, docs);
    await endWith(0);
    expect(on.files.change.panel).toMatchObject({
      shows: "report",
      heading: "Moved 1 of 2.",
      lines: ["notes.txt is still in ~/app."],
    });
    on.files.change.putAway();
    await settle();
    expect(on.files.explorer.path).toBe(app);
    expect(on.files.marks).toEqual(["notes.txt"]);
  });

  it("is told in the message line once the buffer is closed", async () => {
    await walkTo(docs);
    await moveHere();
    on.editor.kill(on.buffer);
    on.shell.disk.move("build", app, docs);
    on.shell.disk.move("notes.txt", app, docs);
    await endWith(0);
    expect(on.editor.messages.concat(on.editor.echo)).toContain("Moved 2 entries to ~/docs.");
  });
});

describe("the end of a change", () => {
  beforeEach(async () => {
    mark(notes);
    on.files.carry("move");
    await walkTo(docs);
    await moveHere();
  });

  it("is told in the message line when another buffer is on screen", async () => {
    const files = on.files;
    on.editor.show(
      on.editor.createBuffer({ kind: "text", name: "other", mode: "text-mode", content: "" }),
    );
    on.shell.disk.move("notes.txt", app, docs);
    await endWith(0);
    expect(on.editor.echo).toBe("Moved notes.txt to ~/docs.");
    expect(files.said.words).toBe("Moved notes.txt to ~/docs.");
  });

  it("has Show it open the shell the line ran in", async () => {
    await endWith(1);
    on.shell.sessions = [...on.shell.sessions, { ...on.shell.sessions[0]!, id: "s2" }];
    on.shell.sessionId = "s2";
    await on.files.showBlock("b1");
    expect(on.shell.sessionId).toBe("s1");
    expect(showBlock).toHaveBeenCalledWith("b1");
  });

  it("has no Show it once the shell the line ran in has ended", async () => {
    await endWith(1);
    expect(on.files.canShowTheBlock).toBe(true);
    on.shell.sessions = [];
    expect(on.files.canShowTheBlock).toBe(false);
  });
});

describe("a tap on a file", () => {
  it("is no longer wanted once another buffer is on screen", async () => {
    on.files.tap(rowNamed("notes.txt"));
    await settle();
    const [, isStillWanted] = openInEditor.mock.calls[0] as unknown as [string, () => boolean];
    openInEditor.mockReturnValueOnce(new Promise(() => undefined));
    on.files.tap(rowNamed("todo.txt"));
    const isTheSecondWanted = openInEditor.mock.calls[1] as unknown as [string, () => boolean];
    expect(isStillWanted()).toBe(false);
    expect(isTheSecondWanted[1]()).toBe(true);
    on.editor.show(
      on.editor.createBuffer({ kind: "text", name: "other", mode: "text-mode", content: "" }),
    );
    expect(isTheSecondWanted[1]()).toBe(false);
  });

  it("opens the editor, and the reader where the editor cannot take it", async () => {
    on.files.tap(rowNamed("notes.txt"));
    await settle();
    expect(openInEditor).toHaveBeenCalledWith(`${app}/notes.txt`, expect.any(Function));
    expect(on.files.viewer.file).toBeUndefined();
    openInEditor.mockResolvedValueOnce(false);
    on.files.tap(rowNamed("notes.txt"));
    await settle();
    expect(on.files.viewer.file?.name).toBe("notes.txt");
    on.files.backToTheFolder();
    expect(on.files.viewer.file).toBeUndefined();
    expect(arrivedRows()).toEqual(["notes.txt"]);
  });
});

describe("without a shell on the machine", () => {
  beforeEach(() => (on.shell.sessionId = undefined));

  it("nothing is marked, and a line says what a change needs", () => {
    expect(on.files.canChange).toBe(false);
    expect(on.files.said.words).toBe("Changes need a shell on laptop.");
  });

  it("Start shell brings the changes back", async () => {
    on.files.startAShell();
    await settle();
    expect(on.files.canChange).toBe(true);
    expect(on.files.said.words).toBe("");
  });
});

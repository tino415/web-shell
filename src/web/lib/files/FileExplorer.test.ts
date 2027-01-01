import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type {
  BrowsedEntry,
  DirectoryReading,
  EntryKind,
  FileReading,
  FolderMeasuring,
} from "../../../shared/files";
import type { MachineFacts, TargetSummary } from "../../../shared/machine";
import type { BlockSummary, ClientMessage, SessionSummary } from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import { plainOutput } from "../output/rendered-output";
import { ShellState } from "../shell/shell-state.svelte";
import type { OpenFile } from "../text/file-commands";
import FileExplorer from "./FileExplorer.svelte";
import type { ThisFolder } from "./files-to-manage";
import type { FolderToOpen } from "./folder-to-open";
import { recallFolders } from "./recent-folders";

const directory = "/home/dev/src/web-shell";
const facts: MachineFacts = {
  hostname: "box",
  user: "dev",
  home: "/home/dev",
  osName: "Linux",
  kernel: "6",
  arch: "x86_64",
  bashVersion: "5.2",
  commandNames: [],
  completionSources: { bashCompletion: false, carapace: false, fish: false },
};
const machine: TargetSummary = {
  id: "local",
  kind: "local",
  label: "box",
  status: "connected",
  facts,
};
const inTheRepo: SessionSummary = { id: "s1", targetId: "local", cwd: directory, createdAt: 1 };
const elsewhere: SessionSummary = { id: "s2", targetId: "local", cwd: "/etc", createdAt: 2 };
const otherMachine: TargetSummary = { ...machine, id: "remote", kind: "ssh", label: "far" };
const onTheOther: SessionSummary = { id: "s3", targetId: "remote", cwd: "/srv", createdAt: 3 };

let connection: Connection;
let socket: FakeSocket;
let shell: ShellState;
let onClose: () => void;
let onEdit: Mock<(path: string, isStillWanted: () => boolean) => Promise<boolean>>;
let onAddWord: Mock<(word: string) => boolean>;
let onShowBlock: Mock<(blockId: string) => void>;
let onManage: Mock<(wanted: ThisFolder) => void>;
let onChanged: Mock<() => void>;
let openInEditor: OpenFile[];
let openOn: (folder: FolderToOpen) => Promise<void>;
let close: () => Promise<void>;

beforeEach(async () => {
  vi.useFakeTimers();
  const sockets = new FakeSockets();
  connection = new Connection({
    url: "ws://shell/ws",
    openSocket: sockets.openSocket,
    isLoggedIn: async () => true,
  });
  shell = new ShellState({
    connection,
    memory: { recall: () => "s1", remember: () => undefined },
    renderer: { render: async (data, size) => plainOutput(data, size.cols) },
  });
  connection.start();
  socket = sockets.latest();
  socket.open();
  socket.receive({
    type: "ready",
    user: "dev",
    targets: [machine, otherMachine],
    sessions: [inTheRepo, elsewhere, onTheOther],
  });
  await settle();
  onClose = vi.fn();
  onEdit = vi.fn(async () => false);
  onAddWord = vi.fn(() => true);
  onShowBlock = vi.fn();
  onManage = vi.fn();
  onChanged = vi.fn();
  openInEditor = [];
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
  const { rerender } = render(FileExplorer, {
    shell,
    folder: ofSession(inTheRepo),
    onRun: (line: string) => void shell.run(line),
    onEdit,
    onClose,
    onAddWord,
    onShowBlock,
    onManage,
    onChanged,
    filesInEditor: {
      openAt: async () => openInEditor,
      whileChanging: async (_: string, __: readonly string[], change: () => Promise<unknown>) => {
        await change();
      },
    },
  });
  openOn = (folder) => rerender({ folder });
  close = () => rerender({ folder: undefined });
  await settle();
});

afterEach(() => {
  cleanup();
  connection.stop();
  vi.useRealTimers();
  localStorage.clear();
});

function ofSession({ targetId, cwd }: SessionSummary): FolderToOpen {
  return { targetId, path: cwd, followsSession: true };
}

function endSession(session: SessionSummary): void {
  socket.receive({ type: "sessionClosed", sessionId: session.id });
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

function entry(name: string, kind: EntryKind = "file"): BrowsedEntry {
  return { name, kind, isLink: false, size: 5, modifiedAt: null };
}

function browsedPaths(): string[] {
  return socket.sent.flatMap((message) => (message.type === "browse" ? [message.path] : []));
}

function requestIdOf(message: ClientMessage): string {
  return "requestId" in message ? message.requestId : "";
}

async function answer(reading: DirectoryReading): Promise<void> {
  socket.receive({ type: "browsed", requestId: requestIdOf(socket.lastSent()), reading });
  await settle();
}

async function answerWith(...entries: BrowsedEntry[]): Promise<void> {
  await answer({ opened: true, entries, truncated: false });
}

function readPaths(): string[] {
  return socket.sent.flatMap((message) => (message.type === "readFile" ? [message.path] : []));
}

async function answerRead(reading: FileReading): Promise<void> {
  socket.receive({ type: "fileRead", requestId: requestIdOf(socket.lastSent()), reading });
  await settle();
}

async function answerWithText(text: string): Promise<void> {
  await answerRead({ read: true, text, truncated: false });
}

async function failLastRequest(): Promise<void> {
  const requestId = requestIdOf(socket.lastSent());
  socket.receive({ type: "failed", requestId, message: "took longer than 5000 ms" });
  await settle();
}

async function goBackByGesture(): Promise<{ closes: boolean }> {
  const closes = await fireEvent(
    screen.getByRole("dialog", { name: "Files" }),
    new Event("cancel", { cancelable: true }),
  );
  await settle();
  return { closes };
}

function shownText(): string {
  return screen.getByRole("region", { name: "Text of the file" }).textContent?.trim() ?? "";
}

async function tap(name: string): Promise<void> {
  await fireEvent.click(screen.getByRole("button", { name }));
}

function rowNames(): string[] {
  return within(screen.getByRole("list", { name: "Entries" }))
    .queryAllByRole("button", { name: /, (folder|file)$/ })
    .map((row) => row.getAttribute("aria-label") ?? "");
}

function endingButtons(): string[] {
  const group = screen.queryByRole("group", { name: "Files ending in" });
  if (group === null) return [];
  return within(group)
    .getAllByRole("button")
    .map((button) => button.textContent?.trim() ?? "");
}

function placeNames(): string[] {
  return within(screen.getByRole("list", { name: "Places" }))
    .getAllByRole("button")
    .map((place) => place.querySelector(".name")?.textContent?.trim() ?? "");
}

async function tapPlace(name: string): Promise<void> {
  const list = within(screen.getByRole("list", { name: "Places" }));
  await fireEvent.click(list.getByText(name));
}

function nameFilter(): HTMLElement {
  return screen.getByRole("searchbox", { name: "Part of a name" });
}

async function filterByName(part: string): Promise<void> {
  await tap("Filter by name");
  await settle();
  await fireEvent.input(nameFilter(), { target: { value: part } });
}

function isOff(name: string): boolean {
  return screen.getByRole<HTMLButtonElement>("button", { name }).disabled;
}

function currentCrumb(): string | undefined {
  return within(screen.getByRole("navigation", { name: "Folder" }))
    .getAllByRole("button")
    .find((crumb) => crumb.getAttribute("aria-current") === "true")
    ?.textContent?.trim();
}

describe("walking folders", () => {
  it("opens on the session's folder", () => {
    expect(socket.lastSent()).toMatchObject({ type: "browse", targetId: "local", path: directory });
    expect(currentCrumb()).toBe("web-shell");
  });

  it("enters a tapped folder and draws no row until it answers", async () => {
    await answerWith(entry("src", "directory"));
    await tap("src, folder");
    expect(browsedPaths().at(-1)).toBe(`${directory}/src`);
    expect(currentCrumb()).toBe("src");
    expect(rowNames()).toEqual([]);
    await answerWith(entry("main.ts"));
    expect(rowNames()).toEqual(["main.ts, file"]);
  });

  it("goes back by Up and by a crumb", async () => {
    await answerWith();
    await tap("Up one folder");
    expect(browsedPaths().at(-1)).toBe("/home/dev/src");
    await answerWith();
    await tap("~");
    expect(browsedPaths().at(-1)).toBe("/home/dev");
  });

  it("asks for one folder at a time and skips those left meanwhile", async () => {
    await tap("Up one folder");
    await tap("Up one folder");
    await tap("Up one folder");
    expect(browsedPaths()).toEqual([directory]);
    await answerWith(entry("README.md"));
    expect(rowNames()).toEqual([]);
    expect(browsedPaths()).toEqual([directory, "/home"]);
    await answerWith(entry("dev", "directory"));
    expect(rowNames()).toEqual(["dev, folder"]);
  });

  it("keeps the focus in the list when the tapped row goes away", async () => {
    await answerWith(entry("src", "directory"));
    screen.getByRole("button", { name: "src, folder" }).focus();
    await tap("src, folder");
    expect(document.activeElement).toBe(screen.getByRole("list", { name: "Entries" }));
  });

  it("says that the machine is still being asked after a second and a half", async () => {
    await vi.advanceTimersByTimeAsync(1500);
    expect(screen.getByText("Still asking the machine…")).toBeTruthy();
  });
});

describe("using a path", () => {
  it("adds a file by the plus on its row and stays open", async () => {
    await answerWith(entry("two words.txt"), entry("b.xml"));
    await tap("Add two words.txt");
    expect(onAddWord).toHaveBeenCalledExactlyOnceWith("'two words.txt'");
    expect(isOff("Add two words.txt")).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("1 path added");
    await tap("Add b.xml");
    expect(screen.getByRole("status").textContent).toBe("2 paths added");
    expect(onClose).not.toHaveBeenCalled();
    await tap("Done");
    expect(onClose).toHaveBeenCalled();
  });

  it("closes when the line takes no path, whose message is under the sheet", async () => {
    onAddWord.mockReturnValue(false);
    await answerWith(entry("a.xml"));
    await tap("Add a.xml");
    expect(onClose).toHaveBeenCalled();
    expect(isOff("Add a.xml")).toBe(false);
  });

  it("has no plus on a folder", async () => {
    await answerWith(entry("src", "directory"));
    expect(screen.queryByRole("button", { name: "Add src" })).toBeNull();
  });

  it("forgets what was added when it opens again", async () => {
    await answerWith(entry("a.xml"));
    await tap("Add a.xml");
    await close();
    await openOn(ofSession(inTheRepo));
    await answerWith(entry("a.xml"));
    expect(isOff("Add a.xml")).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("adds the folder shown", async () => {
    await answerWith();
    await tap("Add path");
    expect(onAddWord).toHaveBeenCalledExactlyOnceWith(".");
    expect(isOff("✓ Added")).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("runs cd to the folder shown and closes", async () => {
    await answerWith(entry("src", "directory"));
    await tap("src, folder");
    await answerWith();
    await tap("cd here");
    expect(socket.lastSent()).toMatchObject({
      type: "run",
      sessionId: "s1",
      line: "cd ~/src/web-shell/src",
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("has Done in the place of cd once a path was added", async () => {
    await answerWith(entry("a.xml"), entry("src", "directory"));
    await tap("Add a.xml");
    await tap("src, folder");
    await answerWith();
    expect(screen.queryByRole("button", { name: "cd here" })).toBeNull();
    expect(isOff("Done")).toBe(false);
  });

  it("has no cd to the session's own folder", async () => {
    await answerWith();
    expect(isOff("cd here")).toBe(true);
    expect(isOff("Add path")).toBe(false);
  });
});

describe("a tapped file and the editor", () => {
  function whenTheEditorAnswers(): (opened: boolean) => Promise<void> {
    const { promise, resolve } = Promise.withResolvers<boolean>();
    onEdit.mockReturnValueOnce(promise);
    return async (opened) => {
      resolve(opened);
      await settle();
    };
  }

  it("asks the editor first and leaves the file to it", async () => {
    onEdit.mockResolvedValueOnce(true);
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    expect(onEdit).toHaveBeenCalledWith(`${directory}/a.xml`, expect.any(Function));
    expect(readPaths()).toEqual([]);
  });

  it("shows a file the editor refuses in the viewer", async () => {
    await answerWith(entry("photo.jpg"));
    await tap("photo.jpg, file");
    expect(readPaths()).toEqual([`${directory}/photo.jpg`]);
  });

  it("does not ask the editor for what is neither a file nor a folder", async () => {
    await answerWith(entry("socket", "other"));
    await tap("socket, other");
    expect(onEdit).not.toHaveBeenCalled();
    expect(readPaths()).toEqual([`${directory}/socket`]);
  });

  it("marks the row while the editor reads the file, and asks once", async () => {
    const answerEdit = whenTheEditorAnswers();
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await tap("a.xml, file");
    expect(screen.getByRole("button", { name: "a.xml, file" }).ariaBusy).toBe("true");
    expect(onEdit).toHaveBeenCalledOnce();
    await answerEdit(false);
    expect(screen.queryByRole("button", { name: "a.xml, file", hidden: true })?.ariaBusy).toBe(
      "false",
    );
  });

  it("no longer wants the file once another folder is shown", async () => {
    const answerEdit = whenTheEditorAnswers();
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    const isStillWanted = onEdit.mock.lastCall![1];
    expect(isStillWanted()).toBe(true);
    await tap("Up one folder");
    expect(isStillWanted()).toBe(false);
    await answerEdit(false);
    expect(readPaths()).toEqual([]);
  });

  it("no longer wants the file once the sheet is closed", async () => {
    whenTheEditorAnswers();
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await close();
    expect(onEdit.mock.lastCall![1]()).toBe(false);
  });
});

describe("reading a file", () => {
  const threeFiles = [entry("a.xml"), entry("b.xml"), entry("c.xml")];

  it("shows the text of a tapped file and adds nothing", async () => {
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    expect(socket.lastSent()).toMatchObject({
      type: "readFile",
      targetId: "local",
      path: `${directory}/a.xml`,
    });
    await answerWithText("<batch>&amp;</batch>\n");
    expect(shownText()).toBe("<batch>&amp;</batch>");
    expect(onAddWord).not.toHaveBeenCalled();
  });

  it("adds the file shown", async () => {
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await tap("Add path");
    expect(onAddWord).toHaveBeenCalledExactlyOnceWith("a.xml");
    expect(isOff("✓ Added")).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("1 path added");
    expect(onClose).not.toHaveBeenCalled();
    await tap("Back to the folder");
    expect(isOff("Add a.xml")).toBe(true);
  });

  it("walks the files beside it and skips folders", async () => {
    await answerWith(entry("src", "directory"), entry("a.xml"), entry("b.xml"));
    await tap("a.xml, file");
    await answerWithText("first");
    expect(screen.getByText(/^1 of 2 · /)).toBeTruthy();
    expect(isOff("Previous file")).toBe(true);
    await tap("Next file");
    expect(shownText()).toBe("");
    await answerWithText("second");
    expect(shownText()).toBe("second");
    expect(readPaths()).toEqual([`${directory}/a.xml`, `${directory}/b.xml`]);
    expect(isOff("Next file")).toBe(true);
    expect(isOff("Previous file")).toBe(false);
  });

  it("asks only for the last file of several taps on Next", async () => {
    await answerWith(...threeFiles);
    await tap("a.xml, file");
    await tap("Next file");
    await tap("Next file");
    expect(readPaths()).toEqual([`${directory}/a.xml`]);
    await answerWithText("first");
    expect(shownText()).toBe("");
    expect(readPaths()).toEqual([`${directory}/a.xml`, `${directory}/c.xml`]);
    await answerWithText("third");
    expect(shownText()).toBe("third");
  });

  it("goes back to the list by the back gesture and closes by the next one", async () => {
    await answerWith(...threeFiles);
    await tap("a.xml, file");
    expect(screen.queryByRole("list", { name: "Entries" })).toBeNull();
    expect(await goBackByGesture()).toEqual({ closes: false });
    expect(rowNames()).toEqual(["a.xml, file", "b.xml, file", "c.xml, file"]);
    expect(await goBackByGesture()).toEqual({ closes: true });
  });

  it("puts the focus on the file read last when it goes back", async () => {
    await answerWith(...threeFiles);
    await tap("a.xml, file");
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Text of the file" }));
    await tap("Next file");
    await tap("Back to the folder");
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "b.xml, file" }));
  });

  it("draws the row of a file read beyond the first 300", async () => {
    await answerWith(...Array.from({ length: 302 }, (_, index) => entry(`file${index}`)));
    await tap("file299, file");
    await tap("Next file");
    await tap("Back to the folder");
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "file300, file" }));
  });

  it("follows a cd of the session only after Back", async () => {
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await answerWithText("first");
    socket.receive({ type: "sessionChanged", session: { ...inTheRepo, cwd: "/etc" } });
    await settle();
    expect(shownText()).toBe("first");
    expect(browsedPaths()).toEqual([directory]);
    await tap("Back to the folder");
    await settle();
    expect(browsedPaths()).toEqual([directory, "/etc"]);
    expect(document.activeElement).toBe(screen.getByRole("list", { name: "Entries" }));
  });

  it("opens on the list after it was closed on a file", async () => {
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await close();
    await openOn(ofSession(inTheRepo));
    await answerWith(entry("a.xml"));
    expect(rowNames()).toEqual(["a.xml, file"]);
    expect(screen.queryByRole("region", { name: "File" })).toBeNull();
  });

  it.each([
    [5_300_000, "The first 128 kB of 5.3 MB."],
    [128_001, "The first 128 kB."],
    [0, "The first 128 kB."],
    [null, "The first 128 kB."],
  ])("says how much of a cut file of %s bytes it shows", async (size, words) => {
    await answerWith({ ...entry("dump.xml"), size });
    await tap("dump.xml, file");
    await answerRead({ read: true, text: "<dump>", truncated: true });
    expect(screen.getByText(words)).toBeTruthy();
  });

  it.each([
    ["missing", "This file is no longer there."],
    ["notAFile", "This is not a regular file."],
    ["denied", "No permission to read this file."],
    ["notText", "This is not a text file."],
  ] as const)("says why a %s file is not shown", async (reason, words) => {
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await answerRead({ read: false, reason });
    expect(shownText()).toBe(words);
  });

  it("says that a file is empty", async () => {
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await answerWithText("");
    expect(shownText()).toBe("This file is empty.");
  });

  it("asks again after a failure", async () => {
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await failLastRequest();
    expect(screen.getByText("Could not read this file.")).toBeTruthy();
    await tap("Try again");
    await answerWithText("read now");
    expect(shownText()).toBe("read now");
    expect(readPaths()).toEqual([`${directory}/a.xml`, `${directory}/a.xml`]);
  });

  it("says that the machine is still being asked after a second and a half", async () => {
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await vi.advanceTimersByTimeAsync(1500);
    expect(shownText()).toBe("Still asking the machine…");
  });
});

describe("what a folder shows", () => {
  it("keeps hidden entries out until the switch is on", async () => {
    await answerWith(entry(".git", "directory"), entry("README.md"));
    expect(rowNames()).toEqual(["README.md, file"]);
    await tap("Hidden");
    expect(rowNames()).toEqual([".git, folder", "README.md, file"]);
  });

  it("offers the switch for a folder of only hidden entries", async () => {
    await answerWith(entry(".keep"));
    expect(screen.getByText("Only hidden entries here.")).toBeTruthy();
    await tap("Show hidden");
    expect(rowNames()).toEqual([".keep, file"]);
  });

  it("says that a folder is empty", async () => {
    await answerWith();
    expect(screen.getByText("This folder is empty.")).toBeTruthy();
  });

  it.each([
    ["missing", "This folder is no longer there."],
    ["notADirectory", "This is not a folder."],
    ["denied", "No permission to open this folder."],
  ] as const)("says why a %s folder did not open", async (reason, words) => {
    await answer({ opened: false, reason });
    expect(screen.getByText(words)).toBeTruthy();
    expect(isOff("Add path")).toBe(true);
    expect(isOff("cd here")).toBe(true);
    expect(isOff("Up one folder")).toBe(false);
  });

  it("asks again after a failure", async () => {
    await failLastRequest();
    expect(screen.getByText("Could not read this folder.")).toBeTruthy();
    const askedBefore = browsedPaths();
    await tap("Try again");
    expect(browsedPaths()).toEqual([...askedBefore, directory]);
  });

  it("draws 300 rows until all are asked for", async () => {
    await answerWith(...Array.from({ length: 301 }, (_, index) => entry(`file${index}`)));
    expect(rowNames()).toHaveLength(300);
    await tap("Show all 301");
    expect(rowNames()).toHaveLength(301);
    expect(screen.queryByRole("button", { name: "Show all 301" })).toBeNull();
  });

  it("says when the machine cut the folder", async () => {
    await answer({ opened: true, entries: [entry("a"), entry(".b")], truncated: true });
    expect(screen.getByText("The machine sent the first 2 entries.")).toBeTruthy();
  });
});

describe("files of one ending", () => {
  const exports = [entry("a.xml"), entry("old", "directory"), entry("b.XML"), entry("c.log")];

  it("leaves the folders and the files with the ending, which Next then walks", async () => {
    await answerWith(...exports);
    expect(endingButtons()).toEqual([".xml 2", ".log 1"]);
    await tap(".xml 2");
    expect(rowNames()).toEqual(["old, folder", "a.xml, file", "b.XML, file"]);
    await tap("a.xml, file");
    await answerWithText("one");
    await tap("Next file");
    expect(readPaths()).toEqual([`${directory}/a.xml`, `${directory}/b.XML`]);
    expect(isOff("Next file")).toBe(true);
  });

  it("shows every file again after a second tap", async () => {
    await answerWith(...exports);
    await tap(".xml 2");
    await tap(".xml 2");
    expect(rowNames()).toHaveLength(4);
  });

  it("offers no choice in a folder with one ending", async () => {
    await answerWith(entry("a.xml"), entry("b.xml"), entry("README"));
    expect(endingButtons()).toEqual([]);
  });

  it("holds in the next folder, which says that it has none", async () => {
    await answerWith(...exports);
    await tap(".xml 2");
    await tap("old, folder");
    expect(endingButtons()).toEqual([".xml"]);
    const entries = [entry("older", "directory"), entry("d.log")];
    await answer({ opened: true, entries, truncated: true });
    expect(rowNames()).toEqual(["older, folder"]);
    expect(screen.getByText("No .xml files here.")).toBeTruthy();
    expect(screen.getByText("The machine sent the first 2 entries.")).toBeTruthy();
    await tap("Show all files");
    expect(rowNames()).toEqual(["older, folder", "d.log, file"]);
  });

  it("is over when the sheet opens again", async () => {
    await answerWith(...exports);
    await tap(".xml 2");
    await close();
    await openOn(ofSession(inTheRepo));
    await answerWith(...exports);
    expect(rowNames()).toHaveLength(4);
  });

  it("says that a folder is empty while an ending is picked", async () => {
    await answerWith(...exports);
    await tap(".xml 2");
    await tap("old, folder");
    await answerWith();
    expect(screen.getByText("This folder is empty.")).toBeTruthy();
    expect(screen.queryByText("No .xml files here.")).toBeNull();
  });
});

describe("filtering by name", () => {
  it("leaves the names with the part in any case until a folder is entered", async () => {
    await answerWith(entry("README.md"), entry("Memes", "directory"), entry("src", "directory"));
    await filterByName("ME");
    expect(document.activeElement).toBe(nameFilter());
    expect(rowNames()).toEqual(["Memes, folder", "README.md, file"]);
    await tap("Memes, folder");
    await answerWith(entry("a.txt"));
    expect(rowNames()).toEqual(["a.txt, file"]);
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("says that no name has the part", async () => {
    await answerWith(entry("README.md"));
    await filterByName("foo");
    expect(rowNames()).toEqual([]);
    expect(screen.getByText("No name here contains “foo”.")).toBeTruthy();
  });

  it("names the picked ending when no file with it has the part", async () => {
    await answerWith(entry("a.xml"), entry("README.md"));
    await tap(".xml 1");
    await filterByName("read");
    expect(screen.getByText("No .xml name here contains “read”.")).toBeTruthy();
    await tap("Show all files");
    expect(rowNames()).toEqual(["README.md, file"]);
  });

  it("keeps the filter on Enter and stops it by its button", async () => {
    await answerWith(entry("README.md"), entry("a.txt"));
    await filterByName("me");
    await fireEvent.submit(nameFilter());
    expect(document.activeElement).not.toBe(nameFilter());
    expect(rowNames()).toEqual(["README.md, file"]);
    await tap("Stop filtering");
    expect(rowNames()).toHaveLength(2);
  });

  it("stops on Escape in the field", async () => {
    await answerWith(entry("README.md"), entry("a.txt"));
    await filterByName("me");
    await fireEvent.keyDown(nameFilter(), { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(rowNames()).toHaveLength(2);
  });

  it("goes back to the plain list by the back gesture", async () => {
    await answerWith(entry("README.md"), entry("a.txt"));
    await filterByName("me");
    expect(await goBackByGesture()).toEqual({ closes: false });
    expect(rowNames()).toHaveLength(2);
    expect(await goBackByGesture()).toEqual({ closes: true });
  });
});

describe("places", () => {
  it("shows the session's folder, home and root, and goes home", async () => {
    await answerWith(entry("a.txt"));
    await tap("Places");
    expect(placeNames()).toEqual(["This session's folder", "Home", "Root"]);
    await tapPlace("Home");
    expect(browsedPaths().at(-1)).toBe("/home/dev");
    await answerWith(entry("b.txt"));
    expect(rowNames()).toEqual(["b.txt, file"]);
  });

  it("goes back to the plain list by the back gesture", async () => {
    await answerWith(entry("a.txt"));
    await tap("Places");
    expect(await goBackByGesture()).toEqual({ closes: false });
    expect(rowNames()).toEqual(["a.txt, file"]);
  });

  it("has a folder whose file was read once the sheet opens again", async () => {
    await answerWith(entry("exports", "directory"));
    await tap("exports, folder");
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await answerWithText("one");
    await tap("Back to the folder");
    await tap("Up one folder");
    await close();
    await openOn(ofSession(inTheRepo));
    await answerWith();
    await tap("Places");
    expect(placeNames()).toEqual(["This session's folder", "Home", "Root", "exports"]);
  });

  it("has no folder that did not open", async () => {
    await answerWith(entry("secret", "directory"));
    await tap("secret, folder");
    await answer({ opened: false, reason: "denied" });
    await close();
    expect(recallFolders("local")).toEqual([]);
  });

  it("keeps the folder under the machine it was shown on", async () => {
    await answerWith(entry("exports", "directory"));
    await tap("exports, folder");
    await answerWith(entry("a.xml"));
    void shell.openSession("s3");
    await settle();
    expect(onClose).toHaveBeenCalled();
    await close();
    expect(recallFolders("local")).toEqual([`${directory}/exports`]);
    expect(recallFolders("remote")).toEqual([]);
  });
});

describe("spaces in names", () => {
  const spacesMarkedIn = (element: Element) =>
    [...element.querySelectorAll(".space")].map((space) => space.textContent);
  const entryButtons = () =>
    within(screen.getByRole("list", { name: "Entries" })).getAllByRole("button", {
      name: / (folder|file)$/,
    });

  it("marks the spaces of a row that would be lost in the text", async () => {
    await answerWith(entry("a b"), entry("a  b"), entry("c "), entry("d\ne"));
    expect(entryButtons().map(spacesMarkedIn)).toEqual([["  "], [], [" "], ["↵"]]);
  });

  it("marks them in the breadcrumbs", async () => {
    await answerWith(entry(" old  files", "directory"));
    await fireEvent.click(entryButtons()[0]!);
    const crumb = within(screen.getByRole("navigation", { name: "Folder" }))
      .getAllByRole("button")
      .at(-2)!;
    expect(spacesMarkedIn(crumb)).toEqual([" ", "  "]);
  });
});

const gone: DirectoryReading = { opened: false, reason: "missing" };
const there: DirectoryReading = { opened: true, entries: [], truncated: false };

async function endTheLine(exitCode: number): Promise<void> {
  const block: BlockSummary = {
    id: "b1",
    sessionId: "s1",
    line: "",
    cwd: directory,
    startedAt: 1,
    size: { cols: 80, rows: 24 },
    state: { status: "running" },
  };
  socket.receive({ type: "blockStarted", requestId: requestIdOf(socket.lastSent()), block });
  await settle();
  const state = { status: "exited", exitCode, signal: null, endedAt: 2 } as const;
  socket.receive({ type: "blockExited", block: { ...block, state } });
  await settle();
}

describe("New folder", () => {
  const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Name of the folder" });

  async function askForAFolder(...entries: BrowsedEntry[]): Promise<void> {
    await answerWith(...entries);
    await tap("New folder");
  }

  async function submitName(name: string): Promise<void> {
    await fireEvent.input(field(), { target: { value: name } });
    await tap("Make folder");
    await settle();
    await answer(gone);
  }

  it("waits for the folder to be read", async () => {
    expect(isOff("New folder")).toBe(true);
    await answerWith();
    expect(isOff("New folder")).toBe(false);
  });

  it("asks for a name with the focus in the field and the list out of reach", async () => {
    await askForAFolder();
    expect(document.activeElement).toBe(field());
    expect(screen.queryByRole("list", { name: "Entries" })).toBeNull();
    expect(isOff("Make folder")).toBe(true);
    expect(screen.getByRole("group").textContent).toContain("in ~/src/web-shell");
  });

  it("runs the line, reads the folder again and marks the new row", async () => {
    await askForAFolder(entry("todo.txt"));
    await submitName("notes");
    expect(socket.lastSent()).toMatchObject({ type: "run", line: `mkdir -- ${directory}/notes` });
    expect(onChanged).not.toHaveBeenCalled();
    await endTheLine(0);
    await answer(there);
    await answerWith(entry("todo.txt"), entry("notes", "directory"));
    expect(rowNames()).toEqual(["notes, folder", "todo.txt, file"]);
    const row = screen.getByRole("button", { name: "notes, folder" });
    expect(row.closest(".marked")).not.toBeNull();
    expect(document.activeElement).toBe(row);
    expect(screen.getByRole("status").textContent).toBe("Made notes.");
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves a filter alone that was opened after a slow change was put away", async () => {
    await askForAFolder(entry("report.md"), entry("todo.txt"));
    await submitName("notes");
    await vi.advanceTimersByTimeAsync(2000);
    await tap("Close");
    await tap("Filter by name");
    await fireEvent.input(screen.getByRole("searchbox"), { target: { value: "rep" } });
    await endTheLine(0);
    await answer(there);
    await answerWith(entry("report.md"), entry("todo.txt"), entry("notes", "directory"));
    expect(rowNames()).toEqual(["report.md, file"]);
    expect(screen.getByRole("status").textContent).toBe("Made notes.");
  });

  it("shows hidden names and all files again when they would hide the new row", async () => {
    await askForAFolder(entry("a.md"), entry("b.ts"));
    await submitName(".cache");
    await endTheLine(0);
    await answer(there);
    await answerWith(entry("a.md"), entry("b.ts"), entry(".cache", "directory"));
    expect(rowNames()).toContain(".cache, folder");
  });

  it("offers the block of a line that failed", async () => {
    await askForAFolder();
    await submitName("notes");
    await endTheLine(1);
    await answer(gone);
    await answerWith();
    expect(screen.getByRole("group", { name: "“notes” was not made." })).toBeTruthy();
    await tap("Show it");
    expect(onShowBlock).toHaveBeenCalledWith("b1");
  });

  it("goes back to the list by a step back, which leaves Files open", async () => {
    await askForAFolder(entry("todo.txt"));
    expect(await goBackByGesture()).toEqual({ closes: false });
    expect(rowNames()).toEqual(["todo.txt, file"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "New folder" }));
    expect(await goBackByGesture()).toEqual({ closes: true });
  });
});

describe("the dots on a row", () => {
  const panel = (name: string) => screen.getByRole("group", { name });

  it("name the entry, say what it is and offer to rename it", async () => {
    await answerWith(entry("notes.md"));
    await tap("More for notes.md");
    expect(panel("notes.md").textContent).toContain("file · 5 B");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename" }));
    expect(isOff("Rename")).toBe(false);
  });

  it("offer nothing for a folder that a shell is in, and say why", async () => {
    await answerWith();
    await tap("Up one folder");
    await answerWith(entry("web-shell", "directory"));
    await tap("More for web-shell");
    expect(panel("web-shell").textContent).toContain(
      "A shell is in this folder. Leave it with cd first.",
    );
    expect(isOff("Rename")).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));
  });

  it("are not held back by a shell on another machine", async () => {
    socket.receive({
      type: "sessionChanged",
      session: { ...onTheOther, cwd: `${directory}/docs` },
    });
    await answerWith(entry("docs", "directory"));
    await tap("More for docs");
    expect(isOff("Rename")).toBe(false);
  });

  it("have the focus again once the panel is closed", async () => {
    await answerWith(entry("a.md"), entry("notes.md"));
    await tap("More for notes.md");
    await tap("Close");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More for notes.md" }));
  });
});

describe("the way into the full screen", () => {
  it("is at the end of the path row, with the folder and the Hidden choice", async () => {
    await answerWith(entry("notes.md"));
    await tap("Hidden");
    await tap("Manage files");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onManage).toHaveBeenCalledExactlyOnceWith({
      show: "thisFolder",
      targetId: "local",
      path: directory,
      showsHidden: true,
      marked: undefined,
    });
  });

  it("is a row in the panel of an entry, which it names", async () => {
    await answerWith(entry("notes.md"));
    await tap("More for notes.md");
    await tap("Move, copy or mark more…");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onManage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ path: directory, marked: "notes.md" }),
    );
  });

  it("is not offered for an entry that is left to the shell", async () => {
    await answerWith();
    await tap("Up one folder");
    await answerWith(entry("web-shell", "directory"));
    await tap("More for web-shell");
    expect(screen.queryByRole("button", { name: "Move, copy or mark more…" })).toBeNull();
  });
});

describe("Rename", () => {
  const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "New name" });

  async function askToRename(name: string, kind: EntryKind = "file"): Promise<void> {
    await answerWith(entry(name, kind), entry("todo.txt"));
    await tap(`More for ${name}`);
    await tap("Rename");
  }

  it("starts with the old name, the part before its ending selected", async () => {
    await askToRename("notes.md");
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe("notes.md");
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, "notes".length]);
    expect(isOff("Rename")).toBe(true);
  });

  it("starts with the whole name of a folder selected", async () => {
    await askToRename("release-1.2", "directory");
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, "release-1.2".length]);
  });

  it("says why a name is refused, next to the field", async () => {
    await askToRename("notes.md");
    await fireEvent.input(field(), { target: { value: "todo.txt" } });
    const why = document.getElementById(field().getAttribute("aria-describedby")!);
    expect(why?.textContent).toBe("“todo.txt” is already here. Nothing is overwritten.");
    expect(isOff("Rename")).toBe(true);
  });

  it("tells of a line break that the field cannot show", async () => {
    await askToRename("two\nlines.txt");
    expect(field().value).toBe("two lines.txt");
    expect(screen.getByRole("group").textContent).toContain(
      "A line break in the old name shows as a space here. Rename drops it.",
    );
  });

  it("runs the line, reads the folder again and marks the row", async () => {
    await askToRename("notes.md");
    await fireEvent.input(field(), { target: { value: "ideas.md" } });
    await tap("Rename");
    await settle();
    await answer(gone);
    expect(socket.lastSent()).toMatchObject({
      type: "run",
      line: `mv -nT -- ${directory}/notes.md ${directory}/ideas.md`,
    });
    await endTheLine(0);
    await answer(gone);
    await answer({ opened: false, reason: "notADirectory" });
    await answerWith(entry("ideas.md"), entry("todo.txt"));
    const row = screen.getByRole("button", { name: "ideas.md, file" });
    expect(row.closest(".marked")).not.toBeNull();
    expect(document.activeElement).toBe(row);
    expect(screen.getByRole("status").textContent).toBe("Renamed notes.md to ideas.md.");
  });

  it("gives the focus back to the dots when it is cancelled", async () => {
    await askToRename("notes.md");
    await tap("Cancel");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More for notes.md" }));
  });
});

describe("Delete…", () => {
  const question = () => screen.getByRole("group").textContent!.replace(/\s+/g, " ").trim();

  async function askToDelete(asked: BrowsedEntry): Promise<void> {
    await answerWith(asked, entry("todo.txt"));
    await tap(`More for ${asked.name}`);
    await tap("Delete…");
    await settle();
  }

  async function answerTheCount(measuring: FolderMeasuring): Promise<void> {
    const requestId = requestIdOf(socket.lastSent());
    socket.receive({ type: "folderMeasured", requestId, measuring });
    await settle();
  }

  it("asks about a folder, and waits for the count before it can be deleted", async () => {
    openInEditor = [
      { name: "main.ts", hasUnsavedText: true, isBeingSaved: false },
      { name: "a.ts", hasUnsavedText: false, isBeingSaved: false },
      { name: "b.ts", hasUnsavedText: false, isBeingSaved: false },
    ];
    await askToDelete(entry("build", "directory"));
    expect(socket.lastSent()).toMatchObject({ type: "measureFolder", path: `${directory}/build` });
    expect(question()).toBe(
      "Delete the folder build? ~/src/web-shell/build Counting what is in it… “main.ts” has unsaved text and stays open in the editor. 2 other open files close. There is no undo. Delete folder Keep it",
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep it" }));
    expect(isOff("Delete folder")).toBe(true);

    const counts = { files: 1204, folders: 88, bytes: 48_000_000, whole: true };
    await answerTheCount({ measured: true, ...counts });
    expect(question()).toBe(
      "Delete the folder build? ~/src/web-shell/build 1,204 files in 88 folders, 48 MB. “main.ts” has unsaved text and stays open in the editor. 2 other open files close. There is no undo. Delete folder Keep it",
    );
    expect(isOff("Delete folder")).toBe(false);
  });

  it("asks for five seconds at most, and says that it could not count", async () => {
    await askToDelete(entry("build", "directory"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(question()).toBe(
      "Delete the folder build? ~/src/web-shell/build What is in it could not be counted. There is no undo. Delete folder Keep it",
    );
    expect(isOff("Delete folder")).toBe(false);
  });

  it("asks about a file and a link without a count", async () => {
    await askToDelete(entry("notes.md"));
    expect(question()).toBe(
      "Delete the file notes.md? ~/src/web-shell/notes.md 5 B. There is no undo. Delete file Keep it",
    );
    expect(isOff("Delete file")).toBe(false);
    await tap("Keep it");
    await tap("More for todo.txt");
    expect(screen.getByRole("group", { name: "todo.txt" })).toBeTruthy();
  });

  it("says of a link that what it points to stays", async () => {
    await askToDelete({ ...entry("current", "directory"), isLink: true });
    expect(question()).toBe(
      "Delete the link current? ~/src/web-shell/current Only the link goes. What it points to stays. There is no undo. Delete link Keep it",
    );
    expect(isOff("Delete link")).toBe(false);
  });

  it("runs the line and takes the row away", async () => {
    await askToDelete(entry("notes.md"));
    await tap("Delete file");
    await settle();
    expect(socket.lastSent()).toMatchObject({
      type: "run",
      line: `rm -f -- ${directory}/notes.md`,
    });
    await endTheLine(0);
    await answer(gone);
    await answerWith(entry("todo.txt"));
    expect(rowNames()).toEqual(["todo.txt, file"]);
    expect(screen.getByRole("status").textContent).toBe("Deleted notes.md.");
    expect(document.activeElement).toBe(screen.getByRole("list", { name: "Entries" }));
  });

  it("gives the focus back to the dots when the entry is kept", async () => {
    await askToDelete(entry("notes.md"));
    await tap("Keep it");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More for notes.md" }));
    expect(socket.sent.some(({ type }) => type === "run")).toBe(false);
  });

  it("is off for a folder that a shell is in", async () => {
    await answerWith();
    await tap("Up one folder");
    await answerWith(entry("web-shell", "directory"));
    await tap("More for web-shell");
    expect(isOff("Delete…")).toBe(true);
  });
});

describe("the session it opened for", () => {
  it("asks no session for a folder that waited its turn when it closed", async () => {
    await tap("Up one folder");
    void shell.openSession("s2");
    await close();
    await settle();
    const [first] = socket.sent.filter((message) => message.type === "browse");
    socket.receive({
      type: "browsed",
      requestId: requestIdOf(first!),
      reading: { opened: true, entries: [], truncated: false },
    });
    await settle();
    expect(browsedPaths()).toEqual([directory]);
  });

  it("asks the machine it opened on while a session of another becomes current", async () => {
    await tap("Up one folder");
    const [first] = socket.sent.filter((message) => message.type === "browse");
    void shell.openSession("s3");
    await settle();
    socket.receive({
      type: "browsed",
      requestId: requestIdOf(first!),
      reading: { opened: true, entries: [], truncated: false },
    });
    await settle();
    const asked = socket.sent.flatMap((message) =>
      message.type === "browse" ? [message.targetId] : [],
    );
    expect(asked).toEqual(["local", "local"]);
  });

  it("does not wait on a new machine for the last one", async () => {
    await close();
    void shell.openSession("s3");
    await openOn(ofSession(onTheOther));
    await settle();
    expect(socket.lastSent()).toMatchObject({ type: "browse", targetId: "remote" });
  });

  it("closes when another session becomes current", async () => {
    expect(onClose).not.toHaveBeenCalled();
    void shell.openSession("s2");
    await settle();
    expect(onClose).toHaveBeenCalled();
  });

  it("closes when the session ends", async () => {
    endSession(inTheRepo);
    await settle();
    expect(onClose).toHaveBeenCalled();
  });

  it("follows a cd that ends while its folder is shown", async () => {
    await answerWith();
    socket.receive({ type: "sessionChanged", session: { ...inTheRepo, cwd: "/etc" } });
    await settle();
    expect(browsedPaths()).toEqual([directory, "/etc"]);
  });

  it("stays in a folder walked to when the session moves", async () => {
    await answerWith();
    await tap("Up one folder");
    await answerWith();
    socket.receive({ type: "sessionChanged", session: { ...inTheRepo, cwd: "/etc" } });
    await settle();
    expect(currentCrumb()).toBe("src");
  });

  it("stays through a lost connection", async () => {
    socket.closeFromServer();
    await settle();
    expect(screen.getByText("Could not read this folder.")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("a folder opened with no shell on its machine", () => {
  const srvOnTheOther = { targetId: "remote", path: "/srv", followsSession: false };

  beforeEach(async () => {
    await answerWith();
    await openOn(srvOnTheOther);
    await answerWith(entry("a.xml"), entry("logs", "directory"));
  });

  it("asks the machine and walks its folders", async () => {
    expect(currentCrumb()).toBe("srv");
    await tap("logs, folder");
    expect(socket.lastSent()).toMatchObject({
      type: "browse",
      targetId: "remote",
      path: "/srv/logs",
    });
  });

  it("adds no path and has no cd, in the list and in the viewer", async () => {
    expect(rowNames()).toEqual(["logs, folder", "a.xml, file"]);
    expect(screen.queryByRole("button", { name: /^Add/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "cd here" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^(More for|New folder)/ })).toBeNull();
    await tap("a.xml, file");
    await answerWithText("one");
    expect(shownText()).toBe("one");
    expect(screen.queryByRole("button", { name: /^Add/ })).toBeNull();
  });

  it("has no session's folder among the places", async () => {
    await tap("Places");
    expect(placeNames()).toEqual(["Home", "Root"]);
  });

  it("offers both once a shell on the machine is the one used", async () => {
    void shell.openSession("s3");
    await settle();
    expect(isOff("Add path")).toBe(false);
    expect(isOff("Add a.xml")).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("a folder opened beside a shell", () => {
  beforeEach(async () => {
    await answerWith();
    await openOn({ targetId: "local", path: "/srv", followsSession: false });
    await answerWith();
  });

  it("does not follow a cd", async () => {
    socket.receive({ type: "sessionChanged", session: { ...inTheRepo, cwd: "/srv" } });
    await settle();
    socket.receive({ type: "sessionChanged", session: { ...inTheRepo, cwd: "/etc" } });
    await settle();
    expect(currentCrumb()).toBe("srv");
  });

  it("stays when the shell ends, with nothing left to add a path to", async () => {
    expect(isOff("Add path")).toBe(false);
    endSession(inTheRepo);
    await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(currentCrumb()).toBe("srv");
    expect(screen.queryByRole("button", { name: "Add path" })).toBeNull();
  });
});

describe("a machine that is not connected", () => {
  const refusal = "This machine is not connected. Open a shell on it first.";

  it("is named as the reason for a folder", async () => {
    await answer({ opened: false, reason: "notConnected" });
    expect(screen.getByText(refusal)).toBeTruthy();
  });

  it("is named as the reason for a file", async () => {
    await answerWith(entry("a.xml"));
    await tap("a.xml, file");
    await answerRead({ read: false, reason: "notConnected" });
    expect(shownText()).toBe(refusal);
  });
});

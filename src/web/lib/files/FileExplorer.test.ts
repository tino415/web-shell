import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowsedEntry, DirectoryReading, EntryKind } from "../../../shared/files";
import type { MachineFacts, TargetSummary } from "../../../shared/machine";
import type { ClientMessage, SessionSummary } from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import { plainOutput } from "../output/rendered-output";
import { ShellState } from "../shell/shell-state.svelte";
import FileExplorer from "./FileExplorer.svelte";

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

let connection: Connection;
let socket: FakeSocket;
let shell: ShellState;
let onClose: () => void;
let onAddWord: (word: string) => void;
let setOpen: (open: boolean) => Promise<void>;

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
    targets: [machine],
    sessions: [inTheRepo, elsewhere],
  });
  await settle();
  onClose = vi.fn();
  onAddWord = vi.fn();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
  const { rerender } = render(FileExplorer, {
    shell,
    open: true,
    onRun: (line: string) => void shell.run(line),
    onClose,
    onAddWord,
  });
  setOpen = (open) => rerender({ open });
  await settle();
});

afterEach(() => {
  cleanup();
  connection.stop();
  vi.useRealTimers();
});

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

async function tap(name: string): Promise<void> {
  await fireEvent.click(screen.getByRole("button", { name }));
}

function rowNames(): string[] {
  return within(screen.getByRole("list", { name: "Entries" }))
    .queryAllByRole("button", { name: /, (folder|file)$/ })
    .map((row) => row.getAttribute("aria-label") ?? "");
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
    expect(socket.lastSent()).toMatchObject({ type: "browse", sessionId: "s1", path: directory });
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
  it("adds a tapped file and closes", async () => {
    await answerWith(entry("two words.txt"));
    await tap("two words.txt, file");
    expect(onAddWord).toHaveBeenCalledExactlyOnceWith("'two words.txt'");
    expect(onClose).toHaveBeenCalled();
  });

  it("adds the folder shown", async () => {
    await answerWith();
    await tap("Add path");
    expect(onAddWord).toHaveBeenCalledExactlyOnceWith(".");
    expect(onClose).toHaveBeenCalled();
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

  it("has no cd to the session's own folder", async () => {
    await answerWith();
    expect(isOff("cd here")).toBe(true);
    expect(isOff("Add path")).toBe(false);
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
    socket.receive({
      type: "failed",
      requestId: requestIdOf(socket.lastSent()),
      message: "browse-directory took longer than 5000 ms",
    });
    await settle();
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

describe("spaces in names", () => {
  const spacesMarkedIn = (element: Element) =>
    [...element.querySelectorAll(".space")].map((space) => space.textContent);
  const entryButtons = () =>
    within(screen.getByRole("list", { name: "Entries" })).getAllByRole("button");

  it("marks the spaces of a row that would be lost in the text", async () => {
    await answerWith(entry("a b"), entry("a  b"), entry("c "), entry("d\ne"));
    expect(entryButtons().map(spacesMarkedIn)).toEqual([["  "], [], [" "], ["↵"]]);
  });

  it("marks them in the breadcrumbs", async () => {
    await answerWith(entry(" old  files", "directory"));
    await fireEvent.click(entryButtons()[0]!);
    const crumb = within(screen.getByRole("navigation", { name: "Folder" }))
      .getAllByRole("button")
      .at(-1)!;
    expect(spacesMarkedIn(crumb)).toEqual([" ", "  "]);
  });
});

describe("the session it opened for", () => {
  it("asks no session for a folder that waited its turn when it closed", async () => {
    await tap("Up one folder");
    void shell.openSession("s2");
    await setOpen(false);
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

  it("asks the session it opened for while another one becomes current", async () => {
    await tap("Up one folder");
    const [first] = socket.sent.filter((message) => message.type === "browse");
    void shell.openSession("s2");
    await settle();
    socket.receive({
      type: "browsed",
      requestId: requestIdOf(first!),
      reading: { opened: true, entries: [], truncated: false },
    });
    await settle();
    const asked = socket.sent.flatMap((message) =>
      message.type === "browse" ? [message.sessionId] : [],
    );
    expect(asked).toEqual(["s1", "s1"]);
  });

  it("does not wait in a new session for the machine of the last one", async () => {
    await setOpen(false);
    void shell.openSession("s2");
    await setOpen(true);
    await settle();
    expect(socket.lastSent()).toMatchObject({ type: "browse", sessionId: "s2" });
  });

  it("closes when another session becomes current", async () => {
    expect(onClose).not.toHaveBeenCalled();
    void shell.openSession("s2");
    await settle();
    expect(onClose).toHaveBeenCalled();
  });

  it("closes when the session ends", async () => {
    socket.receive({ type: "sessionClosed", sessionId: "s1" });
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

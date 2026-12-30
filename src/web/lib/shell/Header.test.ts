import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MachineFacts, TargetSummary } from "../../../shared/machine";
import type { SessionSummary } from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import { plainOutput } from "../output/rendered-output";
import Header from "./Header.svelte";
import { ShellState } from "./shell-state.svelte";

const local: TargetSummary = { id: "local", kind: "local", label: "box", status: "connected" };
const factsOfBox: MachineFacts = {
  hostname: "box",
  user: "me",
  home: "/home/me",
  osName: "Linux",
  kernel: "6",
  arch: "x86_64",
  bashVersion: "5.2",
  commandNames: [],
  completionSources: { bashCompletion: false, carapace: false, fish: false },
};
const atHome: SessionSummary = { id: "s1", targetId: "local", cwd: "/home/me", createdAt: 1 };

let connection: Connection;
let socket: FakeSocket;
let onFiles: () => void;
let onBuffers: () => void;
let header: ReturnType<typeof render<typeof Header>>;

beforeEach(() => {
  vi.useFakeTimers();
  const sockets = new FakeSockets();
  connection = new Connection({
    url: "ws://shell/ws",
    openSocket: sockets.openSocket,
    isLoggedIn: async () => true,
  });
  const shell = new ShellState({
    connection,
    memory: { recall: () => "s1", remember: () => undefined },
    renderer: { render: async (data, size) => plainOutput(data, size.cols) },
  });
  connection.start();
  socket = sockets.latest();
  socket.open();
  onFiles = vi.fn();
  onBuffers = vi.fn();
  header = render(Header, {
    shell,
    atStart: false,
    busy: false,
    newVersionInMenu: false,
    menuOpen: false,
    filesOpen: false,
    onMenu: () => undefined,
    onFiles,
    onBuffers,
  });
});

afterEach(() => {
  cleanup();
  connection.stop();
  vi.useRealTimers();
});

function filesButton(): HTMLButtonElement {
  return within(screen.getByRole("banner")).getByRole<HTMLButtonElement>("button", {
    name: "Files",
  });
}

async function greet(sessions: SessionSummary[], targets = [local]): Promise<void> {
  socket.receive({ type: "ready", user: "me", targets, sessions });
  await vi.advanceTimersByTimeAsync(0);
}

function comesBefore(first: Element, second: Element): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

describe("the Files button", () => {
  it("is off until the server answers", async () => {
    socket.closeFromServer();
    await vi.advanceTimersByTimeAsync(0);
    expect(filesButton().disabled).toBe(true);
  });

  it("opens the files with no session", async () => {
    await greet([]);
    expect(filesButton().disabled).toBe(false);
    await fireEvent.click(filesButton());
    expect(onFiles).toHaveBeenCalledOnce();
  });

  it("opens the files of a session", async () => {
    await greet([atHome]);
    expect(filesButton().disabled).toBe(false);
    await fireEvent.click(filesButton());
    expect(onFiles).toHaveBeenCalledOnce();
  });
});

describe("the machine's name", () => {
  it("stays the heading and lists the buffers on a tap", async () => {
    await greet([atHome]);
    const heading = screen.getByRole("heading", { level: 1, name: "box" });
    await fireEvent.click(within(heading).getByRole("button", { name: "box" }));
    expect(onBuffers).toHaveBeenCalledOnce();
  });

  it("gives its place to the name of the app on the start screen", async () => {
    await greet([atHome]);
    await header.rerender({ atStart: true });
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe("web-shell");
    expect(screen.queryByLabelText("Directory /home/me")).toBeNull();
  });

  it("gives its place to the name and the mode of a buffer that is no session", async () => {
    await greet([atHome]);
    await header.rerender({ otherBuffer: { name: "*Messages*", mode: "List", modified: false } });
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe("*Messages*");
    expect(screen.getByText("List")).toBeTruthy();
    expect(screen.queryByLabelText("Directory /home/me")).toBeNull();
  });
});

describe("the folder of a session", () => {
  it("stands whole beside the machine, from the home folder on", async () => {
    const deep = "/home/me/a-project/services/web-frontend/src/lib/components";
    await greet([{ ...atHome, cwd: deep }], [{ ...local, facts: factsOfBox }]);
    expect(screen.getByLabelText(`Directory ${deep}`).textContent?.trim()).toBe(
      "~/a-project/services/web-frontend/src/lib/components",
    );
  });

  it("leaves the state of the machine after its name", async () => {
    await greet([atHome], [{ ...local, status: "connecting" }]);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent?.replace(/\s+/g, " ").trim()).toBe("box · Connecting…");
    expect(screen.getByLabelText("Directory /home/me")).toBeTruthy();
  });
});

describe("the dot of unsaved text", () => {
  it("stands between the name and the mode until the text is saved", async () => {
    await greet([atHome]);
    const notes = { name: "notes.txt", mode: "Text" };
    await header.rerender({ otherBuffer: { ...notes, modified: true } });
    const dot = screen.getByRole("img", { name: "modified" });
    const heading = screen.getByRole("heading", { level: 1, name: "notes.txt" });
    expect(comesBefore(heading, dot)).toBe(true);
    expect(comesBefore(dot, screen.getByText("Text"))).toBe(true);

    await header.rerender({ otherBuffer: { ...notes, modified: false } });
    expect(screen.queryByRole("img", { name: "modified" })).toBeNull();
  });
});

describe("the ring", () => {
  it("turns while a command works", async () => {
    expect(screen.queryByRole("img", { name: "Busy" })).toBeNull();
    await header.rerender({ busy: true });
    expect(screen.getByRole("img", { name: "Busy" })).toBeTruthy();
  });
});

describe("the bar", () => {
  it("has the connection as its only status, with the dot and the ring on", async () => {
    await greet([atHome]);
    await header.rerender({
      busy: true,
      otherBuffer: { name: "notes.txt", mode: "Text", modified: true },
    });
    const bar = within(screen.getByRole("banner"));
    expect(bar.getAllByRole("status").map((status) => status.textContent?.trim())).toEqual([
      "Connected",
    ]);
  });

  it("ends in Files, the connection and Menu written out", () => {
    const bar = within(screen.getByRole("banner"));
    const menu = bar.getByRole("button", { name: "Menu" });
    expect(menu.textContent?.trim()).toBe("Menu");
    expect(comesBefore(filesButton(), bar.getByRole("status"))).toBe(true);
    expect(comesBefore(bar.getByRole("status"), menu)).toBe(true);
  });
});

describe("the Menu button", () => {
  const menuButton = () => screen.getByRole("button", { name: "Menu" });
  const description = () =>
    document.getElementById(menuButton().getAttribute("aria-describedby") ?? "")?.textContent;

  it("wears a dot that says a new version is in the menu", async () => {
    expect(description()).toBeUndefined();
    await header.rerender({ newVersionInMenu: true });
    expect(description()).toBe("A new version is ready.");
  });
});

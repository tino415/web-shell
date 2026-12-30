import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TargetSummary } from "../../../shared/machine";
import type { SessionSummary } from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import { plainOutput } from "../output/rendered-output";
import Header from "./Header.svelte";
import { ShellState } from "./shell-state.svelte";

const local: TargetSummary = { id: "local", kind: "local", label: "box", status: "connected" };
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

async function greet(sessions: SessionSummary[]): Promise<void> {
  socket.receive({ type: "ready", user: "me", targets: [local], sessions });
  await vi.advanceTimersByTimeAsync(0);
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
    await header.rerender({ otherBuffer: { name: "*Messages*", mode: "List" } });
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe("*Messages*");
    expect(screen.getByText("List")).toBeTruthy();
    expect(screen.queryByLabelText("Directory /home/me")).toBeNull();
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

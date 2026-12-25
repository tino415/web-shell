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
  render(Header, { shell, menuOpen: false, filesOpen: false, onMenu: () => undefined, onFiles });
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
  it("is off without a session", async () => {
    await greet([]);
    expect(filesButton().disabled).toBe(true);
  });

  it("opens the files of a session", async () => {
    await greet([atHome]);
    expect(filesButton().disabled).toBe(false);
    await fireEvent.click(filesButton());
    expect(onFiles).toHaveBeenCalledOnce();
  });
});

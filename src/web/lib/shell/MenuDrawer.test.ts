import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TargetSummary } from "../../../shared/machine";
import type { ClientMessage, SessionSummary } from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import { plainOutput } from "../output/rendered-output";
import type { SlideList } from "../picker/slide-list";
import type { TextSize } from "../terminal/text-size";
import MenuDrawer from "./MenuDrawer.svelte";
import { ShellState } from "./shell-state.svelte";

const local: TargetSummary = { id: "local", kind: "local", label: "box", status: "connected" };
const remote: TargetSummary = {
  id: "ssh:far",
  kind: "ssh",
  label: "far",
  status: "disconnected",
};
const atHome: SessionSummary = { id: "s1", targetId: "local", cwd: "/home/me", createdAt: 1 };
const farFailure =
  "The host key of far is not known yet. To accept it, connect once from a terminal on the server's machine: ssh far";

let sockets: FakeSockets;
let connection: Connection;
let socket: FakeSocket;
let shell: ShellState;
let onClose: () => void;
let onTextSize: (size: TextSize) => void;
let onSlideList: (list: SlideList) => void;

beforeEach(async () => {
  vi.useFakeTimers();
  sockets = new FakeSockets();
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
  socket.receive({ type: "ready", user: "me", targets: [local, remote], sessions: [atHome] });
  await vi.advanceTimersByTimeAsync(0);
  onClose = vi.fn();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  onTextSize = vi.fn();
  onSlideList = vi.fn();
  render(MenuDrawer, {
    shell,
    open: true,
    buildId: "test",
    textSize: 13,
    onTextSize,
    slideList: "all",
    onSlideList,
    onClose,
    onLogOut: () => undefined,
  });
});

afterEach(() => {
  cleanup();
  connection.stop();
  vi.useRealTimers();
});

function machine(label: string) {
  return within(screen.getByRole("listitem", { name: label }));
}

function requestIdOf(message: ClientMessage): string {
  return "requestId" in message ? message.requestId : "";
}

describe("the machines in the menu", () => {
  it("lists every machine with its status", () => {
    expect(machine("box").getByRole("status").textContent).toBe("Connected");
    expect(machine("far").getByRole("status").textContent).toBe("Not connected");
  });

  it("shows a remote machine connecting, then its failure in full with a way to try again", async () => {
    await fireEvent.click(machine("far").getByRole("button", { name: "New session on far" }));
    expect(machine("far").getByRole("status").textContent).toBe("Connecting…");
    expect(machine("far").getByRole("button", { name: "New session on far" })).toHaveProperty(
      "disabled",
      true,
    );

    const create = socket.lastSent();
    socket.receive({
      type: "targetChanged",
      target: { ...remote, status: "failed", failure: farFailure },
    });
    socket.receive({ type: "failed", requestId: requestIdOf(create), message: "cut short" });
    await vi.advanceTimersByTimeAsync(0);

    expect(machine("far").getByRole("status").textContent).toBe("Could not connect");
    expect(machine("far").getByText(farFailure)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.click(machine("far").getByRole("button", { name: "Try again on far" }));
    expect(socket.lastSent()).toMatchObject({ type: "createSession", targetId: "ssh:far" });
  });

  it("closes once the new session is open", async () => {
    await fireEvent.click(machine("far").getByRole("button", { name: "New session on far" }));
    const onFar: SessionSummary = { id: "s2", targetId: "ssh:far", cwd: "/home/u", createdAt: 2 };
    socket.receive({
      type: "sessionCreated",
      requestId: requestIdOf(socket.lastSent()),
      session: onFar,
    });
    await vi.advanceTimersByTimeAsync(0);
    socket.receive({
      type: "sessionAttached",
      requestId: requestIdOf(socket.lastSent()),
      session: onFar,
      blocks: [],
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(onClose).toHaveBeenCalled();
  });

  it("names the machine of each session beside its folder", () => {
    expect(
      screen.getByRole("button", { name: "Open session on box in /home/me" }).textContent,
    ).toContain("box");
  });
});

describe("the text size in the menu", () => {
  it("shows the size with the columns of the shell and passes a new size on", async () => {
    const textSize = within(screen.getByRole("group", { name: "Text size" }));
    expect(textSize.getByRole("status").textContent).toBe("Size 13, 80 columns");
    await fireEvent.click(textSize.getByRole("button", { name: "Larger text" }));
    expect(onTextSize).toHaveBeenCalledWith(14);
  });
});

describe("the slide list in the menu", () => {
  it("shows the group and passes a new list on", async () => {
    const slideList = within(screen.getByRole("group", { name: "Slide list" }));
    await fireEvent.click(slideList.getByRole("button", { name: "What fits" }));
    expect(onSlideList).toHaveBeenCalledWith("fits");
  });
});

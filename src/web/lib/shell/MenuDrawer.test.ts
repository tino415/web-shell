import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TargetSummary } from "../../../shared/machine";
import type { BlockSummary, ClientMessage, SessionSummary } from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import type { LispValue } from "../lisp/values";
import { listsFeature } from "../lists";
import { plainOutput } from "../output/rendered-output";
import type { NotificationChoice } from "../notifications/notification-choice";
import type { SlideList } from "../picker/slide-list";
import type { TextSize } from "../terminal/text-size";
import { startEditor, type Editor } from "../kernel";
import MenuDrawer from "./MenuDrawer.svelte";
import type { SessionBuffers } from "./session-buffers";
import { shellFeature } from "./shell-feature";
import { ShellState } from "./shell-state.svelte";

const local: TargetSummary = { id: "local", kind: "local", label: "box", status: "connected" };
const remote: TargetSummary = {
  id: "ssh:far",
  kind: "ssh",
  label: "far",
  status: "disconnected",
};
const atHome: SessionSummary = { id: "s1", targetId: "local", cwd: "/home/me", createdAt: 1 };
const sleeping: BlockSummary = {
  id: "b1",
  sessionId: "s1",
  line: "sleep 300",
  cwd: "/home/me",
  startedAt: 1,
  size: { cols: 80, rows: 24 },
  state: { status: "running" },
};
const farFailure =
  "The host key of far is not known yet. To accept it, connect once from a terminal on the server's machine: ssh far";

let sockets: FakeSockets;
let connection: Connection;
let socket: FakeSocket;
let shell: ShellState;
let onClose: () => void;
let onTextSize: (size: TextSize) => void;
let onSlideList: (list: SlideList) => void;
let onNotifications: (choice: NotificationChoice) => Promise<string | undefined>;
let editor: Editor;
let buffers: SessionBuffers;
let onCommand: (name: string, ...args: LispValue[]) => Promise<void>;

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
  onNotifications = vi.fn(async () => undefined);
  const onInstalled = (installed: SessionBuffers) => (buffers = installed);
  const starting = startEditor({}, [
    listsFeature(),
    shellFeature({
      shell,
      connection,
      onTextSize,
      onSlideList,
      onNotifications,
      onOpenFolder: () => undefined,
      onManageFiles: () => undefined,
      fileEditorLoaded: async () => true,
      onOpenSettings: () => undefined,
      onRunLine: () => undefined,
      onShowOutput: async () => undefined,
      onInsertLine: () => undefined,
      onLogOut: async () => undefined,
      unsavedInBrowser: () => [],
      onInstalled,
    }),
  ]);
  await vi.runOnlyPendingTimersAsync();
  editor = await starting;
  buffers.keepInStep();
  onCommand = (name, ...args) => editor.runCommand(name, args.length > 0 ? args : undefined);
  render(MenuDrawer, {
    shell,
    open: true,
    buildId: "test",
    textSize: 13,
    slideList: "all",
    notifications: "off",
    bufferOf: (sessionId: string) => buffers.bufferOf(sessionId),
    onCommand,
    onClose,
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

describe("the drawer", () => {
  it("is named after what it holds, and so is its cross", async () => {
    expect(screen.getByRole("dialog", { name: "Machines and settings" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Close machines and settings" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves the commands and Log out to the menu", () => {
    for (const row of ["Run command", "Show buffers", "Show keys", "Show messages", "Log out"]) {
      expect(screen.queryByRole("button", { name: row }), row).toBeNull();
    }
  });
});

describe("the machines in the drawer", () => {
  it("lists every machine with its status", () => {
    expect(machine("box").getByRole("status").textContent).toBe("Connected");
    expect(machine("far").getByRole("status").textContent).toBe("Not connected");
  });

  it("shows a remote machine connecting, then its failure in full with a way to try again", async () => {
    await fireEvent.click(machine("far").getByRole("button", { name: "Start shell on far" }));
    expect(machine("far").getByRole("status").textContent).toBe("Connecting…");
    expect(machine("far").getByRole("button", { name: "Start shell on far" })).toHaveProperty(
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
    await fireEvent.click(machine("far").getByRole("button", { name: "Start shell on far" }));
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

describe("the text size in the drawer", () => {
  it("shows the size with the columns of the shell and passes a new size on", async () => {
    const textSize = within(screen.getByRole("group", { name: "Text size" }));
    expect(textSize.getByRole("status").textContent).toBe("Size 13, 80 columns");
    await fireEvent.click(textSize.getByRole("button", { name: "Larger text" }));
    expect(onTextSize).toHaveBeenCalledWith(14);
  });
});

describe("the slide list in the drawer", () => {
  it("shows the group and passes a new list on", async () => {
    const slideList = within(screen.getByRole("group", { name: "Slide list" }));
    await fireEvent.click(slideList.getByRole("button", { name: "What fits" }));
    expect(onSlideList).toHaveBeenCalledWith("fits");
  });
});

describe("the notifications in the drawer", () => {
  it("shows the group and passes the choice on", async () => {
    const notifications = within(screen.getByRole("group", { name: "Notifications" }));
    await fireEvent.click(notifications.getByRole("button", { name: "On" }));
    expect(onNotifications).toHaveBeenCalledWith("on");
  });
});

describe("the sessions in the drawer", () => {
  const closedOnTheServer = expect.objectContaining({ type: "closeSession", sessionId: "s1" });

  async function closeWhileRunning(blocks: BlockSummary[]) {
    const requestId = requestIdOf(socket.sent.find(({ type }) => type === "attachSession")!);
    socket.receive({ type: "sessionAttached", requestId, session: atHome, blocks });
    await fireEvent.click(screen.getByRole("button", { name: "Close session on box in /home/me" }));
    await vi.advanceTimersByTimeAsync(0);
  }

  it("closes a session from its row and stays open", async () => {
    await closeWhileRunning([]);
    expect(socket.sent).toContainEqual(closedOnTheServer);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks before it closes a session that runs a program", async () => {
    await closeWhileRunning([sleeping]);
    expect(editor.minibuffer.active?.prompt).toBe(
      "A program is running in *shell* box; close it anyway? (y or n) ",
    );
    expect(socket.sent).not.toContainEqual(closedOnTheServer);
    editor.minibuffer.pick({ value: "n" });
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sent).not.toContainEqual(closedOnTheServer);
  });
});

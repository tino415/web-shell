import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { TargetSummary } from "../../../shared/machine";
import type { ClientMessage, SessionSummary } from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import type { LispValue } from "../lisp/values";
import { listsFeature } from "../lists";
import { plainOutput } from "../output/rendered-output";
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
const farFailure =
  "The host key of far is not known yet. To accept it, connect once from a terminal on the server's machine: ssh far";

let sockets: FakeSockets;
let connection: Connection;
let socket: FakeSocket;
let shell: ShellState;
let onClose: () => void;
let onTextSize: (size: TextSize) => void;
let onSlideList: (list: SlideList) => void;
let onLogOut: () => Promise<void>;
let editor: Editor;
let buffers: SessionBuffers;
let onCommand: Mock<(name: string, ...args: LispValue[]) => Promise<void>>;
let drawer: ReturnType<typeof render<typeof MenuDrawer>>;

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
  onLogOut = vi.fn(async () => undefined);
  const onInstalled = (installed: SessionBuffers) => (buffers = installed);
  const starting = startEditor({}, [
    listsFeature(),
    shellFeature({
      shell,
      connection,
      onTextSize,
      onSlideList,
      onOpenFolder: () => undefined,
      fileEditorLoaded: async () => true,
      onLogOut,
      unsavedInBrowser: () => [],
      onInstalled,
    }),
  ]);
  await vi.runOnlyPendingTimersAsync();
  editor = await starting;
  buffers.keepInStep();
  onCommand = vi.fn((name, ...args) => editor.runCommand(name, args.length > 0 ? args : undefined));
  drawer = render(MenuDrawer, {
    shell,
    open: true,
    buildId: "test",
    textSize: 13,
    slideList: "all",
    offersNewVersion: false,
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

describe("a new version in the menu", () => {
  it("is offered at the top and reloads the app", async () => {
    expect(screen.queryByRole("button", { name: "Reload to the new version" })).toBeNull();
    await drawer.rerender({ offersNewVersion: true });
    expect(screen.getAllByRole("button")[0]?.textContent?.trim()).toBe("Reload to the new version");
    await fireEvent.click(screen.getByRole("button", { name: "Reload to the new version" }));
    await vi.advanceTimersByTimeAsync(0);
    expect(onClose).toHaveBeenCalledOnce();
    expect(onCommand).toHaveBeenCalledExactlyOnceWith("reload-app");
  });
});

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

describe("the commands in the menu", () => {
  it.each([
    ["Run a command", "M-x "],
    ["Buffers", "*Buffers*"],
    ["Keys", "*Bindings*"],
    ["Messages", "*Messages*"],
  ])("%s closes the menu and opens %s", async (row, opened) => {
    await fireEvent.click(screen.getByRole("button", { name: row }));
    await vi.advanceTimersByTimeAsync(0);
    expect(onClose).toHaveBeenCalled();
    expect(editor.minibuffer.active?.prompt ?? editor.current?.name).toBe(opened);
  });

  it("logs out by the command", async () => {
    await fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    await vi.advanceTimersByTimeAsync(0);
    expect(onClose).toHaveBeenCalled();
    expect(onLogOut).toHaveBeenCalledOnce();
  });

  it("closes a session from its row and stays open", async () => {
    await fireEvent.click(screen.getByRole("button", { name: "Close session on box in /home/me" }));
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sent).toContainEqual(
      expect.objectContaining({ type: "closeSession", sessionId: "s1" }),
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});

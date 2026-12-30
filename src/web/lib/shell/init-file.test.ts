import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiRoutes } from "../../../shared/protocol";
import { startEditor, type Editor } from "../kernel";
import { textFeature } from "../text";
import { createFakeMachine, refuse, type FakeMachine } from "../text/fake-machine";
import { findFile, type FileContext } from "../text/file-commands";
import type { TextBuffer } from "../text/text-buffer.svelte";
import example from "./init-example.lisp?raw";
import { installInitFile } from "./init-file";

const folder = "/home/me/.config/web-shell";
const path = `${folder}/init.lisp`;
const mistake = '(defvar above t)\n\n(define-kye ctl-x-map "j" nil)\n(defvar below t)\n';

class Disk {
  readonly files = new Map<string, { text: string; modifiedMs: number }>();
  readonly folders = new Set([folder]);
  readonly server: FakeMachine = createFakeMachine();
  whileReading: () => void = () => {};
  private clock = 0;

  constructor() {
    const { server } = this;
    server.answer("/api/machine", () => ({ home: "/home/me", user: "me", host: "box" }));
    server.answer("/api/files/read", (request) => this.read(request as { path: string }));
    server.answer("/api/files/write", (request) => this.write(request as WriteRequest));
    server.answer("/api/files/stat", (request) => {
      if (!this.folders.has((request as { path: string }).path)) this.refuseAsMissing();
      return {};
    });
    server.answer("/api/files/make-directory", (request) => {
      this.folders.add((request as { path: string }).path);
      return {};
    });
  }

  put(name: string, text: string): void {
    this.files.set(name, { text, modifiedMs: ++this.clock });
  }

  textOf(name: string): string | undefined {
    return this.files.get(name)?.text;
  }

  private read({ path: name }: { path: string }) {
    this.whileReading();
    if (this.folders.has(name)) refuse("is-a-directory", "a folder")();
    return { path: name, ...(this.files.get(name) ?? this.refuseAsMissing()) };
  }

  private write({ path: name, text }: WriteRequest) {
    if (!this.folders.has(name.slice(0, name.lastIndexOf("/")))) this.refuseAsMissing();
    this.put(name, text);
    return { path: name, modifiedMs: this.clock };
  }

  private refuseAsMissing(): never {
    return refuse("not-found", "there is none")() as never;
  }
}

type WriteRequest = ApiRoutes["/api/files/write"]["request"];

let disk: Disk;
let editor: Editor;
let context: FileContext;

beforeEach(async () => {
  disk = new Disk();
  const { machine } = disk.server;
  editor = await startEditor({}, [textFeature({ machine })]);
  context = { editor, machine };
  installInitFile(context);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function shownText(): TextBuffer {
  return editor.current!.content as TextBuffer;
}

function lineOfTheCursor(): number {
  const { state, point } = shownText();
  return state.doc.lineAt(point).number;
}

describe("the menu's row for the init file", () => {
  it("opens an example while there is no file, unmodified and not on disk", async () => {
    await editor.runCommand("edit-init-file");
    expect(editor.current).toMatchObject({ path, mode: "init-file-mode", modified: false });
    expect(shownText().text()).toBe(example);
    expect(editor.echo).toBe("An example, not saved yet. Load saves and runs it.");
    expect(disk.files.size).toBe(0);
  });

  it("opens the file that is there, an empty one without the example", async () => {
    disk.put(path, "");
    await editor.runCommand("edit-init-file");
    expect(editor.current).toMatchObject({ path, mode: "init-file-mode" });
    expect(shownText().text()).toBe("");
    expect(editor.echo).toBe("");
  });

  it("has Load as the first button of the row", async () => {
    await editor.runCommand("edit-init-file");
    expect(editor.touchRow[0]).toMatchObject({ label: "Load" });
  });

  it("gives the file its mode when it was opened under Files before", async () => {
    disk.put(path, "(defvar mine t)");
    await findFile(context, path);
    expect(editor.current?.mode).toBe("lisp-mode");
    const opened = editor.current;
    await editor.runCommand("edit-init-file");
    expect(editor.current).toBe(opened);
    expect(editor.current?.mode).toBe("init-file-mode");
  });

  it("says that a folder stands in its place", async () => {
    disk.folders.add(path);
    await editor.runCommand("edit-init-file");
    expect(editor.echo).toBe(`${path} is a folder`);
  });

  it("reads the server's own machine while a file of another machine is on screen", async () => {
    disk.put("/far:/srv/notes", "far away");
    await findFile(context, "/far:/srv/notes");
    await editor.runCommand("edit-init-file");
    expect(disk.server.calls.at(-1)).toEqual({ path: "/api/files/read", request: { path } });
  });
});

describe("Load", () => {
  it("saves the example and runs it without a message of its own", async () => {
    await editor.runCommand("edit-init-file");
    await editor.runCommand("load-init-file");
    expect(disk.textOf(path)).toBe(example);
    expect(editor.messages.slice(-2)).toEqual([`Wrote ${path}`, "Init file loaded"]);
    expect(editor.lisp.describeFunction("disk-space")).toMatchObject({
      kind: "command",
      label: "Disk",
    });
    expect(editor.lisp.describeFunction("find-text")).toMatchObject({
      kind: "command",
      label: "Find text",
    });
    expect(editor.touchRow.map(({ label }) => label)).toContain("Disk");
  });

  it("asks once to make the missing folder", async () => {
    disk.folders.clear();
    await editor.runCommand("edit-init-file");
    const loading = editor.runCommand("load-init-file");
    await settle();
    expect(editor.minibuffer.active?.prompt).toContain(`Make missing folder ${folder}?`);
    editor.minibuffer.pick({ value: "y" });
    await loading;
    expect(disk.textOf(path)).toBe(example);
    expect(editor.echo).toBe("Init file loaded");
  });

  it("runs nothing when the save is refused", async () => {
    disk.folders.clear();
    await editor.runCommand("edit-init-file");
    const loading = editor.runCommand("load-init-file");
    await settle();
    editor.minibuffer.pick({ value: "n" });
    await loading;
    expect(editor.echo).toBe("Not saved");
    expect(editor.lisp.functionNamed("disk-space")).toBeUndefined();
  });

  it("puts the cursor on the line of a mistake, and keeps what stands above it", async () => {
    disk.put(path, mistake);
    await editor.runCommand("edit-init-file");
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe("init.lisp:3: Symbol's function definition is void: define-kye");
    expect(lineOfTheCursor()).toBe(3);
    expect(editor.lisp.isBound("above")).toBe(true);
    expect(editor.lisp.isBound("below")).toBe(false);
  });

  it("puts the cursor on the line of a bracket that is never closed", async () => {
    disk.put(path, "(defvar above t)\n(defvar open\n\n");
    await editor.runCommand("edit-init-file");
    await editor.runCommand("load-init-file");
    expect(lineOfTheCursor()).toBe(2);
    expect(editor.lisp.isBound("above")).toBe(false);
  });

  it("runs the file with no buffer of it open, and the menu's row then shows the mistake", async () => {
    disk.put(path, mistake);
    await editor.runCommand("load-init-file");
    editor.clearEcho();
    await editor.runCommand("edit-init-file");
    expect(editor.echo).toBe("init.lisp:3: Symbol's function definition is void: define-kye");
    expect(lineOfTheCursor()).toBe(3);
  });

  it("shows a file that changed on disk as it was run", async () => {
    disk.put(path, "(defvar before t)");
    await editor.runCommand("edit-init-file");
    disk.put(path, "(defvar after t)");
    await editor.runCommand("load-init-file");
    expect(shownText().text()).toBe("(defvar after t)");
    expect(editor.current?.modified).toBe(false);
    expect(editor.lisp.isBound("after")).toBe(true);
    expect(editor.lisp.isBound("before")).toBe(false);
  });

  it("keeps what is typed while it reads the file", async () => {
    disk.put(path, "(defvar mine t)");
    await editor.runCommand("edit-init-file");
    disk.put(path, "(defvar theirs t)");
    disk.whileReading = () => shownText().insertAtPoint(";");
    await editor.runCommand("load-init-file");
    expect(shownText().text()).toBe(";(defvar mine t)");
    expect(editor.lisp.isBound("theirs")).toBe(true);
  });

  it("saves nothing when the file itself asks for it", async () => {
    disk.put(path, "(load-init-file)");
    await editor.runCommand("edit-init-file");
    const ownRun = editor.load("(load-init-file)", "init.lisp");
    shownText().insertAtPoint("; draft\n");
    await ownRun;
    expect(editor.echo).toBe("init.lisp:1: The init file is still loading. Quit stops it.");
    expect(disk.textOf(path)).toBe("(load-init-file)");
  });

  it("says that there is no file yet", async () => {
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe("There is no init file yet. Menu, Init file opens an example.");
  });

  it("forgets the mistake of a file that was deleted since", async () => {
    disk.put(path, mistake);
    await editor.runCommand("load-init-file");
    disk.files.clear();
    await editor.runCommand("edit-init-file");
    expect(shownText().text()).toBe(example);
    expect(editor.echo).toBe("An example, not saved yet. Load saves and runs it.");
    expect(lineOfTheCursor()).toBe(1);
  });

  it("runs nothing when a file is only opened or saved", async () => {
    const load = vi.spyOn(editor, "load");
    disk.put(path, mistake);
    await editor.runCommand("edit-init-file");
    shownText().insertAtPoint(";");
    await editor.runCommand("save-buffer");
    expect(disk.textOf(path)).toBe(`;${mistake}`);
    expect(load).not.toHaveBeenCalled();
  });
});

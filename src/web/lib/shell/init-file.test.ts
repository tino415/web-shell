import * as svelte from "svelte";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { ApiRoutes } from "../../../shared/protocol";
import { diagramFeature } from "../diagram";
import { diagramController } from "../diagram/diagram-controller.svelte";
import { startEditor, type Editor } from "../kernel";
import { answer, evaluate, minibufferOpens } from "../kernel/test-support";
import { intern } from "../lisp";
import { messageRows } from "../lists/help-rows";
import { textFeature } from "../text";
import { createFakeMachine, refuse, type FakeMachine } from "../text/fake-machine";
import { restoreText } from "../text/text-kind";
import { findFile, writeFile, type FileContext } from "../text/file-commands";
import type { TextBuffer } from "../text/text-buffer.svelte";
import savedBefore from "./init-before-one-name.lisp?raw";
import example from "./init-example.lisp?raw";
import { installInitFile, type StartOfTheFile } from "./init-file";

vi.mock("svelte", { spy: true });

const folder = "/home/me/.config/web-shell";
const path = `${folder}/init.lisp`;
const mistake = '(defvar above t)\n\n(define-kye ctl-x-map "j" nil)\n(defvar below t)\n';

class Disk {
  readonly files = new Map<string, { text: string; modifiedMs: number }>();
  readonly folders = new Set([folder]);
  readonly server: FakeMachine = createFakeMachine();
  whileReading: () => void | Promise<void> = () => {};
  whileWriting: () => void = () => {};
  whileMakingAFolder: () => void | Promise<void> = () => {};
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
    server.answer("/api/files/make-directory", async (request) => {
      await this.whileMakingAFolder();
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

  private async read({ path: name }: { path: string }) {
    await this.whileReading();
    if (this.folders.has(name)) refuse("is-a-directory", "a folder")();
    return { path: name, ...(this.files.get(name) ?? this.refuseAsMissing()) };
  }

  private write({ path: name, text }: WriteRequest) {
    if (!this.folders.has(name.slice(0, name.lastIndexOf("/")))) this.refuseAsMissing();
    this.put(name, text);
    this.whileWriting();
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
let loadAtStart: () => Promise<StartOfTheFile>;

beforeEach(async () => {
  disk = new Disk();
  const { machine } = disk.server;
  editor = await startEditor({}, [textFeature({ machine }), diagramFeature()]);
  context = { editor, machine };
  localStorage.clear();
  ({ loadAtStart } = installInitFile(context));
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function shownText(): TextBuffer {
  return editor.current!.content as TextBuffer;
}

const diagram = () => diagramController(editor, editor.current!);
const lineOfTheDiagram = () => diagram().fileStatus?.words;
const wordsOfTheButton = () => diagram().fileStatus?.button?.label;

async function startFromTheExample(): Promise<void> {
  await editor.runCommand("open-init-file");
  diagram().startFrom(diagram().example!.text);
}

function failureOfTheRowOf(name: string) {
  const ran = editor.ranLog.entries.filter((entry) => entry.kind === "ran");
  return ran.find(({ command }) => command.name === name)!.failure;
}

function lineOfTheCursor(): number {
  const { state, point } = shownText();
  return state.doc.lineAt(point).number;
}

describe("the menu's row for the init file", () => {
  it("opens an empty diagram while there is no file, with the example as an offer", async () => {
    await editor.runCommand("open-init-file");
    expect(editor.current).toMatchObject({
      path,
      view: "diagram",
      mode: "init-diagram-mode",
      modified: false,
    });
    expect(shownText().text()).toBe("");
    expect(editor.messages).toEqual([]);
    expect(disk.files.size).toBe(0);
    expect(lineOfTheDiagram()).toBe("No init file yet");
    expect(diagram().example).toEqual({ button: "Start from the example", text: example });
  });

  it("opens the file that is there as a diagram, an empty one as saved", async () => {
    disk.put(path, "");
    await editor.runCommand("open-init-file");
    expect(editor.current).toMatchObject({ path, view: "diagram", mode: "init-diagram-mode" });
    expect(shownText().text()).toBe("");
    expect(editor.echo).toBe("");
    expect(lineOfTheDiagram()).toBe("Saved · not loaded");
  });

  it("opens a file with nothing selected, so Add adds to the file", async () => {
    disk.put(path, '(defcommand mine ()\n  (message "hi"))\n');
    await editor.runCommand("open-init-file");
    expect(diagram().selection).toBeUndefined();
  });

  it("opens a file that is no Lisp yet as a diagram too, with its broken part", async () => {
    disk.put(path, "(defcommand mine (\n");
    await editor.runCommand("open-init-file");
    expect(editor.current).toMatchObject({ view: "diagram", mode: "init-diagram-mode" });
    expect(diagram().projection.diagram.items.map(({ type }) => type)).toEqual(["unreadable"]);
  });

  it("has Load as the first button of the text's row", async () => {
    await editor.runCommand("open-init-file");
    await editor.runCommand("show-as-text");
    expect(editor.touchRow[0]).toMatchObject({ label: "Load" });
  });

  it("gives the file its mode when it was opened under Files before", async () => {
    disk.put(path, "(defvar mine t)");
    await findFile(context, path);
    expect(editor.current?.mode).toBe("lisp-mode");
    const opened = editor.current;
    await editor.runCommand("open-init-file");
    expect(editor.current).toBe(opened);
    expect(editor.current?.mode).toBe("init-file-mode");
  });

  it("says that a folder stands in its place", async () => {
    disk.folders.add(path);
    await editor.runCommand("open-init-file");
    expect(editor.echo).toBe(`${path} is a folder`);
  });

  it("reads the server's own machine while a file of another machine is on screen", async () => {
    disk.put("/far:/srv/notes", "far away");
    await findFile(context, "/far:/srv/notes");
    await editor.runCommand("open-init-file");
    expect(disk.server.calls.at(-1)).toEqual({ path: "/api/files/read", request: { path } });
  });
});

describe("Load", () => {
  it("tells its row in Messages why the file did not load", async () => {
    disk.put(path, "(defvar mine");
    await editor.runCommand("load-init-file");
    expect(editor.echo).toMatch(/^init\.lisp/);
    const [row] = messageRows(editor);
    expect(row!.detail!.replace(/\d\d:\d\d:\d\d/, "<time>")).toBe(
      `Built in, <time>. Failed: ${editor.echo}`,
    );
  });

  it("tells its row in Messages that it was quit", async () => {
    disk.put(path, "(while t)");
    const running = editor.runCommand("load-init-file");
    await vi.waitFor(() => expect(editor.loading).toBe(true));
    await editor.runCommand("quit");
    await running;
    expect(failureOfTheRowOf("load-init-file")).toEqual({ kind: "quit" });
  });

  it("saves the example and runs it without a message of its own", async () => {
    await startFromTheExample();
    await editor.runCommand("load-init-file");
    expect(disk.textOf(path)).toBe(example);
    expect(editor.messages.slice(-2)).toEqual([`Wrote ${path}`, "Init file loaded"]);
    expect(editor.lisp.describeFunction("disk-space")).toMatchObject({
      kind: "command",
      button: "Disk",
    });
    expect(editor.lisp.describeFunction("find-text")).toMatchObject({ kind: "command" });
    expect(editor.touchRow.map(({ label }) => label)).toContain("Disk");
  });

  it("an init file saved before the rename still loads, binds its keys and keeps its buttons", async () => {
    disk.put(path, savedBefore);
    await editor.runCommand("open-init-file");
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe("Init file loaded");
    const { globalMap } = editor;
    expect(globalMap.lookup(["C-x", "j"])).toEqual({ kind: "command", command: "disk-space" });
    expect(globalMap.lookup(["C-x", "f"])).toEqual({ kind: "command", command: "open-file" });

    await editor.runCommand("show-as-text");
    const row = editor.touchRow.map(({ label }) => label);
    expect(row.filter((label) => label === "Save")).toHaveLength(1);
    expect(row).toEqual(expect.arrayContaining(["Disk", "Switch branch", "Notes"]));

    const running = editor.runCommand("run-command");
    await minibufferOpens(editor);
    const listed = editor.minibuffer.active!.candidates.map(({ value }) => value);
    expect(listed).toEqual(
      expect.arrayContaining([
        "Disk space",
        "Find text",
        "Switch branch",
        "Show commit",
        "Push this branch",
        "Open notes",
      ]),
    );
    editor.minibuffer.quit();
    await running;
  });

  it("makes the missing folder of its file without a question", async () => {
    disk.folders.clear();
    await startFromTheExample();
    await editor.runCommand("load-init-file");
    expect([...disk.folders]).toEqual([folder]);
    expect(disk.textOf(path)).toBe(example);
    expect(editor.echo).toBe("Init file loaded");
  });

  it("leaves the question about a missing folder to the Save key", async () => {
    disk.folders.clear();
    await startFromTheExample();
    const saving = editor.runCommand("save");
    await settle();
    expect(editor.minibuffer.active?.prompt).toContain(`Make missing folder ${folder}?`);
    editor.minibuffer.pick({ value: "n" });
    await saving;
    expect(editor.echo).toBe("Not saved");
    expect(disk.files.size).toBe(0);
  });

  it("runs nothing when the save is refused", async () => {
    await startFromTheExample();
    disk.whileWriting = refuse("permission-denied", "Not written: permission denied");
    await editor.runCommand("load-init-file");
    expect(editor.echo).toContain("permission denied");
    expect(editor.lisp.functionNamed("disk-space")).toBeUndefined();
    expect(lineOfTheDiagram()).toBe("Not saved · not loaded");
  });

  it("starts from the key row as it stood before the file first ran", async () => {
    const line = (name: string) => `(add-to-list 'touch-row '${name})\n`;
    const command = (name: string) => `(defcommand ${name} () nil)\n`;
    const row = () => editor.touchRow.map(({ label }) => label);
    disk.put(path, command("one") + line("one"));
    await loadAtStart();
    const before = row();
    expect(before).toContain("One");
    disk.put(path, command("two") + line("two"));
    await editor.runCommand("load-init-file");
    expect(row()).toEqual(before.map((label) => (label === "One" ? "Two" : label)));
    disk.put(path, command("two"));
    await editor.runCommand("load-init-file");
    await editor.runCommand("load-init-file");
    expect(row()).toEqual(before.filter((label) => label !== "One"));
  });

  it("keeps the key row of the last load when the file does not read", async () => {
    const row = () => editor.touchRow.map(({ label }) => label);
    disk.put(path, "(defvar half");
    await loadAtStart();
    disk.put(path, example);
    await editor.runCommand("load-init-file");
    const before = row();
    expect(before).toContain("Disk");
    disk.put(path, `${example}(defvar half`);
    await editor.runCommand("load-init-file");
    expect(editor.echo).toContain("Missing )");
    expect(row()).toEqual(before);
  });

  it("makes no file of an empty text", async () => {
    await editor.runCommand("open-init-file");
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe("There is no init file yet. Menu, Open init file starts one.");
    expect(disk.files.size).toBe(0);
  });

  it("runs nothing of a text that changed before it was written", async () => {
    await startFromTheExample();
    const makeFolder = Promise.withResolvers<void>();
    disk.whileMakingAFolder = () => makeFolder.promise;
    const loading = editor.runCommand("load-init-file");
    await settle();
    shownText().insertAtPoint("(defvar later t)\n");
    makeFolder.resolve();
    await loading;
    expect(editor.echo).toBe("The buffer changed, try again");
    expect(disk.files.size).toBe(0);
    expect(editor.lisp.isBound("later")).toBe(false);
  });

  it("runs nothing when the overwrite is declined, though Undo made the text clean", async () => {
    disk.put(path, "(defvar mine t)");
    await editor.runCommand("open-init-file");
    shownText().insertAtPoint("; draft\n");
    disk.whileWriting = refuse("changed-on-disk", "changed");
    const loading = editor.runCommand("load-init-file");
    await settle();
    expect(editor.minibuffer.active?.prompt).toContain("changed on disk; save anyway?");
    shownText().undo();
    expect(shownText().modified).toBe(false);
    editor.minibuffer.pick({ value: "n" });
    await loading;
    expect(editor.echo).toBe("Not saved");
    expect(editor.lisp.isBound("mine")).toBe(false);
  });

  it("runs nothing when Save as moved the buffer to another file meanwhile", async () => {
    await startFromTheExample();
    const copy = `${folder}/copy.lisp`;
    const { current: buffer } = editor;
    const makeFolder = Promise.withResolvers<void>();
    disk.whileMakingAFolder = () => makeFolder.promise;
    const loading = editor.runCommand("load-init-file");
    await settle();
    await writeFile(context, { editor, buffer: buffer!, text: shownText() }, copy);
    makeFolder.resolve();
    await loading;
    expect(buffer!.path).toBe(copy);
    expect(editor.lisp.functionNamed("disk-space")).toBeUndefined();
  });

  it("puts the cursor on the line of a mistake, and keeps what stands above it", async () => {
    disk.put(path, mistake);
    await editor.runCommand("open-init-file");
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe("init.lisp:3: Symbol's function definition is void: define-kye");
    expect(lineOfTheCursor()).toBe(3);
    expect(editor.lisp.isBound("above")).toBe(true);
    expect(editor.lisp.isBound("below")).toBe(false);
  });

  it("puts the cursor on the line of a bracket that is never closed", async () => {
    disk.put(path, "(defvar above t)\n(defvar open\n\n");
    await editor.runCommand("open-init-file");
    await editor.runCommand("load-init-file");
    expect(lineOfTheCursor()).toBe(2);
    expect(editor.lisp.isBound("above")).toBe(false);
  });

  it("runs the file with no buffer of it open, and the menu's row then shows the mistake", async () => {
    disk.put(path, mistake);
    await editor.runCommand("load-init-file");
    editor.clearEcho();
    await editor.runCommand("open-init-file");
    expect(editor.echo).toBe("init.lisp:3: Symbol's function definition is void: define-kye");
    expect(lineOfTheCursor()).toBe(3);
  });

  it("shows a file that changed on disk as it was run", async () => {
    disk.put(path, "(defvar before t)");
    await editor.runCommand("open-init-file");
    disk.put(path, "(defvar after t)");
    await editor.runCommand("load-init-file");
    expect(shownText().text()).toBe("(defvar after t)");
    expect(editor.current?.modified).toBe(false);
    expect(editor.lisp.isBound("after")).toBe(true);
    expect(editor.lisp.isBound("before")).toBe(false);
  });

  it("keeps what is typed while it reads the file", async () => {
    disk.put(path, "(defvar mine t)");
    await editor.runCommand("open-init-file");
    disk.put(path, "(defvar theirs t)");
    disk.whileReading = () => shownText().insertAtPoint(";");
    await editor.runCommand("load-init-file");
    expect(shownText().text()).toBe(";(defvar mine t)");
    expect(editor.lisp.isBound("theirs")).toBe(true);
  });

  it("saves nothing when the file itself asks for it", async () => {
    disk.put(path, "(load-init-file)");
    await editor.runCommand("open-init-file");
    const ownRun = editor.load("(load-init-file)", "init.lisp");
    shownText().insertAtPoint("; draft\n");
    await ownRun;
    expect(editor.echo).toBe("init.lisp:1: The init file is still loading. Quit stops it.");
    expect(disk.textOf(path)).toBe("(load-init-file)");
  });

  it("runs what it saved when more is typed while it saves", async () => {
    disk.put(path, "(defvar before t)");
    await editor.runCommand("open-init-file");
    shownText().insertAtPoint("(defvar typed t)");
    disk.whileWriting = () => shownText().insertAtPoint(";");
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe("Init file loaded");
    expect(editor.lisp.isBound("typed")).toBe(true);
    expect(editor.current?.modified).toBe(true);
  });

  it("writes an open file again that was deleted since", async () => {
    disk.put(path, "(defvar mine t)");
    await editor.runCommand("open-init-file");
    disk.files.clear();
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe("Init file loaded");
    expect(disk.textOf(path)).toBe("(defvar mine t)");
  });

  it("knows the time of a file written again with the same text", async () => {
    disk.put(path, "(defvar mine t)");
    await editor.runCommand("open-init-file");
    disk.put(path, "(defvar mine t)");
    await editor.runCommand("load-init-file");
    expect(shownText().modifiedMs).toBe(disk.files.get(path)?.modifiedMs);
  });

  it("refuses on a copy saved elsewhere", async () => {
    disk.put(path, "(defvar mine t)");
    await editor.runCommand("open-init-file");
    disk.folders.add("/srv");
    const target = { editor, buffer: editor.current!, text: shownText() };
    await writeFile(context, target, "/srv/init.lisp");
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe(`Load runs ${path}, not this copy of it.`);
    expect(editor.lisp.isBound("mine")).toBe(false);
  });

  it("says that a folder stands in the file's place", async () => {
    disk.folders.add(path);
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe(`${path} is a folder`);
  });

  it("forgets the mistake once the text is another", async () => {
    disk.put(path, mistake);
    await editor.runCommand("open-init-file");
    await editor.runCommand("load-init-file");
    shownText().insertAtPoint(";");
    editor.clearEcho();
    await editor.runCommand("open-init-file");
    expect(editor.echo).toBe("");
  });

  it("says that there is no file yet", async () => {
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe("There is no init file yet. Menu, Open init file starts one.");
  });

  it("forgets the mistake of a file that was deleted since", async () => {
    disk.put(path, mistake);
    await editor.runCommand("load-init-file");
    disk.files.clear();
    await editor.runCommand("open-init-file");
    expect(shownText().text()).toBe("");
    expect(editor.echo).toBe("");
    expect(lineOfTheDiagram()).toBe("No init file yet");
  });

  it("runs nothing when a file is only opened or saved", async () => {
    const load = vi.spyOn(editor, "load");
    disk.put(path, mistake);
    await editor.runCommand("open-init-file");
    shownText().insertAtPoint(";");
    await editor.runCommand("save");
    expect(disk.textOf(path)).toBe(`;${mistake}`);
    expect(load).not.toHaveBeenCalled();
  });
});

describe("the start of the app", () => {
  const mark = "web-shell.init-file-loading";
  const skipped = "Init file skipped: it did not finish last time. Load tries it again.";

  it("runs the file", async () => {
    disk.put(path, example);
    await loadAtStart();
    expect(editor.lisp.describeFunction("disk-space")?.kind).toBe("command");
    expect(editor.messages).toEqual([]);
    expect(editor.buffers).toEqual([]);
  });

  it("says nothing about a file that is not there", async () => {
    localStorage.setItem(mark, "true");
    await loadAtStart();
    expect(editor.messages).toEqual([]);
    expect(localStorage.getItem(mark)).toBeNull();
  });

  it("says a mistake with its line, and the commands above it work", async () => {
    disk.put(path, `(defcommand hello () (message "Hello"))\n${mistake}`);
    await loadAtStart();
    expect(editor.echo).toBe("init.lisp:4: Symbol's function definition is void: define-kye");
    await editor.runCommand("hello");
    expect(editor.echo).toBe("Hello");
  });

  it("says the line of a missing bracket, and nothing of the file works", async () => {
    disk.put(path, "(defvar above t)\n(defvar open\n");
    await loadAtStart();
    expect(editor.echo).toBe("init.lisp:2: Missing )");
    expect(editor.lisp.isBound("above")).toBe(false);
  });

  it("says the line of a keymap that leads back to itself", async () => {
    disk.put(path, '(defvar above t)\n(define-key ctl-x-map "j" ctl-x-map)');
    await loadAtStart();
    expect(editor.echo).toBe("init.lisp:2: ctl-x-map would lead back to itself");
  });

  it("skips a file that did not finish, until Load has run it", async () => {
    localStorage.setItem(mark, "true");
    disk.put(path, "(defvar mine t)");
    await loadAtStart();
    expect(editor.echo).toBe(skipped);
    expect(editor.lisp.isBound("mine")).toBe(false);
    expect(localStorage.getItem(mark)).not.toBeNull();

    editor.clearEcho();
    await editor.runCommand("open-init-file");
    expect(editor.echo).toBe(skipped);
    await editor.runCommand("load-init-file");
    expect(editor.lisp.isBound("mine")).toBe(true);
    expect(localStorage.getItem(mark)).toBeNull();
  });

  it("is marked while the file runs, and not after a success or a mistake", async () => {
    const marks: (string | null)[] = [];
    const look = () => void marks.push(localStorage.getItem(mark));
    editor.lisp.defineFunction({ name: "look", doc: "", parameters: [], run: look });
    disk.put(path, "(look)");
    await loadAtStart();
    expect(marks).toEqual(["true"]);
    expect(localStorage.getItem(mark)).toBeNull();
    disk.put(path, mistake);
    await editor.runCommand("load-init-file");
    expect(localStorage.getItem(mark)).toBeNull();
  });

  it("ends a file that never does by Quit, and is not marked after it", async () => {
    disk.put(path, "(defvar above t)\n(while t)");
    const loading = loadAtStart();
    await vi.waitFor(() => expect(editor.loading).toBe(true));
    await editor.runCommand("quit");
    await loading;
    expect(editor.echo).toBe("init.lisp:2: Quit");
    expect(localStorage.getItem(mark)).toBeNull();
  });

  it("stays marked when the page cannot be drawn after the file has run", async () => {
    disk.put(path, "(defvar mine t)");
    vi.mocked(svelte.tick).mockRejectedValueOnce(new Error("not drawn"));
    await expect(loadAtStart()).rejects.toThrow("not drawn");
    expect(localStorage.getItem(mark)).not.toBeNull();
  });

  it("says once why the file was not read", async () => {
    disk.put(path, "(defvar mine t)");
    const reason = `permission denied for ${path}`;
    disk.whileReading = refuse("permission-denied", `Not read: ${reason}`);
    await loadAtStart();
    expect(editor.messages).toEqual([`Init file not read: ${reason}`]);
  });

  it("is not over while the server cannot be reached", async () => {
    disk.put(path, "(defvar mine t)");
    disk.whileReading = refuse("unreachable", "The server cannot be reached.");
    expect(await loadAtStart()).toBe("unreachable");
    disk.whileReading = () => {};
    expect(await loadAtStart()).toBe("over");
    expect(editor.lisp.isBound("mine")).toBe(true);
  });

  it("runs the file when the browser has no room for the mark", async () => {
    disk.put(path, "(defvar mine t)");
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    onTestFinished(() => setItem.mockRestore());
    await loadAtStart();
    expect(editor.lisp.isBound("mine")).toBe(true);
  });

  it("leaves the command that ran meanwhile without its failure", async () => {
    disk.put(path, mistake);
    await evaluate(editor, '(defcommand asks ((name string "Name: ")) nil)');
    const running = editor.runCommand("asks");
    await loadAtStart();
    await answer(editor, "me");
    await running;
    expect(failureOfTheRowOf("asks")).toBeUndefined();
  });

  it("does not run the file again when Load did while it was read", async () => {
    disk.put(path, '(message "ran")');
    const { promise: isRead, resolve: read } = Promise.withResolvers<void>();
    disk.whileReading = () => isRead;
    const starting = loadAtStart();
    await settle();
    disk.whileReading = () => {};
    await editor.runCommand("load-init-file");
    read();
    await starting;
    expect(editor.messages.filter((message) => message === "ran")).toHaveLength(1);
  });

  it("runs what is on disk, not text that came back unsaved", async () => {
    disk.put(path, "(defvar on-disk t)");
    const draft = { name: "init.lisp", mode: "init-file-mode", path, point: 0 };
    await restoreText(editor, context.machine, { ...draft, text: "(defvar draft t)" });
    await loadAtStart();
    expect(editor.lisp.isBound("on-disk")).toBe(true);
    expect(editor.lisp.isBound("draft")).toBe(false);
  });

  it("runs nothing of another Lisp file opened at the same time", async () => {
    disk.put(path, "(defvar mine t)");
    disk.put("/srv/other.lisp", "(defvar other t)");
    await Promise.all([loadAtStart(), findFile(context, "/srv/other.lisp")]);
    expect(editor.lisp.isBound("mine")).toBe(true);
    expect(editor.lisp.isBound("other")).toBe(false);
  });
});

describe("the init file as a diagram", () => {
  async function openAsDiagram(text: string): Promise<void> {
    disk.put(path, text);
    await editor.runCommand("open-init-file");
  }

  it("stays one when the menu's row opens it again", async () => {
    await openAsDiagram("(one)");
    await editor.runCommand("open-init-file");
    expect(editor.current).toMatchObject({ path, view: "diagram", mode: "init-diagram-mode" });
  });

  it("keeps its text on screen when the menu's row opens it again as text", async () => {
    await openAsDiagram("(one)");
    await editor.runCommand("show-as-text");
    await editor.runCommand("open-init-file");
    expect(editor.current).toMatchObject({ path, view: "text", mode: "init-file-mode" });
  });

  it("leaves Load to its text's row, and both rows lead to the other one", async () => {
    await openAsDiagram("(one)");
    const row = editor.touchRow.map(({ label }) => label);
    expect(row[0]).toBe("Text");
    expect(row).not.toContain("Load");
    await editor.runCommand("show-as-text");
    expect(editor.touchRow.slice(0, 3).map(({ label }) => label)).toEqual([
      "Load",
      "Diagram",
      "TAB",
    ]);
  });

  it("selects the step on the line of a mistake outside any command", async () => {
    await openAsDiagram(mistake);
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe("init.lisp:3: Symbol's function definition is void: define-kye");
    const { selectedStep } = diagramController(editor, editor.current!);
    expect(selectedStep?.head).toBe("define-kye");
    expect(editor.current).toMatchObject({ view: "diagram", mode: "init-diagram-mode" });
  });

  it("says where the file stands from the first command to a load", async () => {
    await editor.runCommand("open-init-file");
    expect([lineOfTheDiagram(), wordsOfTheButton()]).toEqual(["No init file yet", undefined]);
    diagram().startFrom("(defvar mine t)\n");
    expect([lineOfTheDiagram(), wordsOfTheButton()]).toEqual([
      "Not saved · not loaded",
      "Save and load",
    ]);
    await editor.runCommand("save");
    expect([lineOfTheDiagram(), wordsOfTheButton()]).toEqual(["Saved · not loaded", "Load"]);
    await diagram().fileStatus!.button!.run();
    expect([lineOfTheDiagram(), wordsOfTheButton()]).toEqual([
      "Loaded · runs at every start",
      undefined,
    ]);
    diagram().deletePart(diagram().projection.diagram.definitions[0] ?? diagram().steps[0]!);
    expect(lineOfTheDiagram()).toBe("Not saved · not loaded");
  });

  it("says that the file runs while it does", async () => {
    await openAsDiagram("(while t)");
    const loading = editor.runCommand("load-init-file");
    await vi.waitFor(() => expect(editor.loading).toBe(true));
    expect([lineOfTheDiagram(), wordsOfTheButton()]).toEqual(["Loading…", undefined]);
    await editor.runCommand("quit");
    await loading;
    expect(lineOfTheDiagram()).toBe("Stopped at line 1: Quit");
  });

  it("is loaded after a start that ran it, and skipped after one that did not finish", async () => {
    disk.put(path, "(defvar mine t)");
    localStorage.setItem("web-shell.init-file-loading", "true");
    await loadAtStart();
    await editor.runCommand("open-init-file");
    expect([lineOfTheDiagram(), wordsOfTheButton()]).toEqual([
      "Skipped at start: it did not finish",
      "Load",
    ]);
    await diagram().fileStatus!.button!.run();
    expect(lineOfTheDiagram()).toBe("Loaded · runs at every start");
  });

  it("has nothing loaded once a later load stopped, though its first text is back", async () => {
    await openAsDiagram("(defvar mine t)");
    await editor.runCommand("load-init-file");
    shownText().replace(0, shownText().text().length, "(nowhere)");
    await editor.runCommand("load-init-file");
    shownText().replace(0, shownText().text().length, "(defvar mine t)");
    await editor.runCommand("save");
    expect(lineOfTheDiagram()).toBe("Saved · not loaded");
  });

  it("leads from the words of a stopped load to the step on its line", async () => {
    await openAsDiagram(mistake);
    await editor.runCommand("load-init-file");
    const { words, tone, button, reveal } = diagram().fileStatus!;
    expect([words, tone, button?.label]).toEqual([
      "Stopped at line 3: Symbol's function definition is void: define-kye",
      "bad",
      "Load again",
    ]);
    diagram().select(undefined);
    editor.clearEcho();
    reveal!();
    expect(editor.echo).toBe("init.lisp:3: Symbol's function definition is void: define-kye");
    expect(diagram().selectedStep?.head).toBe("define-kye");
  });

  it("shows nothing selected after a load without a fault", async () => {
    await openAsDiagram("(defvar mine t)");
    diagram().select(diagram().steps[0]);
    await editor.runCommand("load-init-file");
    expect(diagram().selection).toBeUndefined();
  });

  it("runs nothing until Save and load", async () => {
    const load = vi.spyOn(editor, "load");
    disk.folders.clear();
    await editor.runCommand("open-init-file");
    diagram().startFrom(diagram().example!.text);
    shownText().undo();
    const adding = diagram().add();
    await answer(editor, "New command");
    await settle();
    await answer(editor, "Free memory");
    await adding;
    const command = () => diagram().projection.diagram.definitions[0]!;
    diagram().toggleKeyRow(command());
    const renaming = diagram().rename(command());
    await answer(editor, "Memory");
    await renaming;
    await editor.runCommand("show-as-text");
    await editor.runCommand("show-as-diagram");
    expect(load).toHaveBeenCalledTimes(0);
    expect(editor.lisp.functionNamed("free-memory")).toBeUndefined();
    await diagram().fileStatus!.button!.run();
    expect(load).toHaveBeenCalledTimes(1);
    expect(editor.touchRow.map(({ label }) => label)).toContain("Memory");
    expect(disk.textOf(path)).toBe("(defcommand memory ())\n\n(add-to-list 'touch-row 'memory)\n");
  });

  it("refuses a new command with the name of one the app has", async () => {
    await editor.runCommand("open-init-file");
    const adding = editor.runCommand("add-to-diagram");
    await settle();
    editor.minibuffer.pick({ value: "defcommand" });
    await settle();
    editor.minibuffer.pick({ value: "Undo" });
    await adding;
    expect(editor.echo).toBe("Undo is already a command of the app");
    expect(shownText().text()).toBe("");
  });

  it("is not loaded from a copy of it", async () => {
    await openAsDiagram("(defvar mine t)");
    disk.folders.add("/srv");
    const target = { editor, buffer: editor.current!, text: shownText() };
    await writeFile(context, target, "/srv/init.lisp");
    expect(editor.current).toMatchObject({ view: "diagram", mode: "init-diagram-mode" });
    expect(diagram().fileStatus).toBeUndefined();
    expect(diagram().example).toBeUndefined();
    await editor.runCommand("load-init-file");
    expect(editor.echo).toBe(`Load runs ${path}, not this copy of it.`);
    expect(editor.lisp.isBound("mine")).toBe(false);
  });
});

describe("the diagram style", () => {
  const styleNow = () => editor.lisp.variable("diagram-style");

  it("gives way to the one the init file sets", async () => {
    await editor.runCommand("switch-diagram-style");
    expect(styleNow()).toBe(intern("blocks"));
    disk.put(path, "(setq diagram-style 'tree)");
    await loadAtStart();
    expect(styleNow()).toBe(intern("tree"));
  });
});

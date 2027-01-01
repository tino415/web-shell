import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { DirectoryReading } from "../../../shared/files";
import type { TextReading } from "../../../shared/text-files";
import type { SessionStore } from "../kernel";
import { intern } from "../lisp";
import { TextBuffer } from "../text";
import * as textBuffers from "../text/text-buffers";
import { box, FakeShell, far, sessionOn } from "./fake-shell";
import { installFileEditor, type FileEditor } from "./file-editor";
import { SavedBuffers } from "./saved-buffers";

let fake: FakeShell;
let files: FileEditor;

beforeEach(() => startWith());

async function startWith(
  session?: SessionStore,
  filesAreBack = Promise.resolve(),
  shell = sessionOn(box, "s1"),
) {
  fake?.stop();
  fake = await FakeShell.with([shell], { session });
  files = await installFileEditor(fake.editor, {
    machines: { connection: fake.connection, targets: () => [box, far] },
    filesAreBack,
  });
}

afterEach(() => fake.stop());

async function answerRead(reading: TextReading): Promise<void> {
  await fake.settle();
  const { requestId } = fake.asked("readTextFile");
  await fake.receive({ type: "textFileRead", requestId, reading });
}

async function answerBrowse(): Promise<void> {
  const { requestId } = fake.asked("browse");
  const notes = { name: "notes", kind: "file", isLink: false, size: 1, modifiedAt: 1 } as const;
  const reading: DirectoryReading = { opened: true, entries: [notes], truncated: false };
  await fake.receive({ type: "browsed", requestId, reading });
}

describe("the editor of files", () => {
  it("brings the views of a text buffer", () => {
    expect(Object.keys(files.views)).toEqual(["text", "diagram"]);
  });

  describe("while the files of the last visit come back", () => {
    let bring: () => void;

    beforeEach(() => startWith(undefined, new Promise((resolve) => (bring = resolve))));

    it("opens no file", async () => {
      const opening = files.open("/x", () => true);
      await fake.settle();
      expect(() => fake.asked("readTextFile")).toThrow();
      bring();
      await answerRead({ done: true, text: "one", modifiedMs: 5 });
      expect(await opening).toBe(true);
    });

    it("does not say yet which files are open", async () => {
      const told = vi.fn();
      void files.openFilesAt("/x").then(told);
      await fake.settle();
      expect(told).not.toHaveBeenCalled();
      await textBuffers.createTextBuffer(fake.editor, { path: "/x", text: "one" });
      bring();
      await vi.waitFor(() =>
        expect(told).toHaveBeenCalledWith([expect.objectContaining({ name: "x" })]),
      );
    });

    it("lets no change on disk start", async () => {
      const change = vi.fn(async () => async () => ({ path: "/y" }));
      void files.whileChangingOnDisk(["/x"], change);
      await fake.settle();
      expect(change).not.toHaveBeenCalled();
      bring();
      await vi.waitFor(() => expect(change).toHaveBeenCalledTimes(1));
    });

    it("runs no command that opens one", async () => {
      void fake.editor.runCommand("find-file", ["/y"]);
      void fake.editor.runCommand("scratch-buffer");
      await fake.settle();
      expect(() => fake.asked("readTextFile")).toThrow();
      expect(fake.shown).toBe("*shell* box");
      bring();
      await vi.waitFor(() => expect(fake.shown).toBe("*scratch*"));
      expect(fake.asked("readTextFile")).toMatchObject({ path: "/y" });
    });

    it("leaves the user on the shell chosen meanwhile", async () => {
      fake.stop();
      await startWith(undefined, new Promise((resolve) => (bring = resolve)));
      await fake.editor.runCommand("view-messages");
      const running = fake.editor.runCommand("scratch-buffer");
      await fake.settle();
      fake.editor.show(fake.buffers.bufferOf("s1")!);
      bring();
      await running;
      expect(fake.shown).toBe("*shell* box");
    });

    it("goes to scratch over the file that came back", async () => {
      const running = fake.editor.runCommand("scratch-buffer");
      await fake.settle();
      const spec = { path: "/x", text: "one" };
      fake.editor.show(await textBuffers.createTextBuffer(fake.editor, spec));
      bring();
      await running;
      expect(fake.shown).toBe("*scratch*");
    });

    it("says that the server cannot be reached", async () => {
      fake.loseTheServer();
      await fake.editor.runCommand("scratch-buffer");
      expect(fake.editor.echo).toBe("The server cannot be reached. Try again once it is.");
    });

    it("asks for the name of a file already", async () => {
      void fake.editor.runCommand("find-file");
      await fake.settle();
      expect(fake.editor.minibuffer.active?.prompt).toBe("Find file: ");
    });
  });

  it("lists the folder of the shell on screen, on that shell's machine, for a file's name", async () => {
    await startWith(undefined, Promise.resolve(), sessionOn(far, "s1", { cwd: "/srv" }));
    void fake.editor.runCommand("find-file");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.input).toBe("/far:/srv/");
    const { targetId, path } = fake.asked("browse");
    expect({ targetId, path }).toEqual({ targetId: "ssh:far", path: "/srv" });
    await answerBrowse();
    fake.editor.minibuffer.pick(fake.editor.minibuffer.active!.candidates[0]!);
    await fake.settle();
    expect(fake.asked("readTextFile")).toMatchObject({ targetId: "ssh:far", path: "/srv/notes" });
  });

  it.each(["write-file", "save-buffer"])("lists the names for %s of a new buffer", async (save) => {
    await fake.editor.runCommand("scratch-buffer");
    void fake.editor.runCommand(save);
    await fake.settle();
    await answerBrowse();
    expect(fake.editor.minibuffer.active?.candidates).toMatchObject([{ label: "notes" }]);
    fake.editor.minibuffer.quit();
  });

  it("lists the names once the server is reached, with no letter typed", async () => {
    fake.loseTheServer();
    await fake.settle();
    void fake.editor.runCommand("find-file");
    await fake.settle();
    expect(() => fake.asked("browse")).toThrow();
    await fake.reachTheServerAgain();
    await answerBrowse();
    expect(fake.editor.minibuffer.active?.candidates).toMatchObject([{ label: "notes" }]);
  });

  it("opens a file of another machine under that machine's name", async () => {
    const opening = files.open("/far:/srv/notes", () => true);
    await fake.settle();
    expect(fake.asked("readTextFile")).toMatchObject({ targetId: "ssh:far", path: "/srv/notes" });
    await answerRead({ done: true, text: "one", modifiedMs: 5 });
    expect(await opening).toBe(true);
    expect(fake.editor.current).toMatchObject({ name: "notes", path: "/far:/srv/notes" });
    expect((fake.editor.current!.content as TextBuffer).text()).toBe("one");
  });

  it.each(["notText", "tooLarge", "missing", "denied", "isADirectory"] as const)(
    "leaves a file refused as %s to the viewer, with no buffer and no message",
    async (failure) => {
      const opening = files.open("/x", () => true);
      await answerRead({ done: false, failure });
      expect(await opening).toBe(false);
      expect(fake.shown).toBe("*shell* box");
      expect(fake.editor.echo).toBe("");
    },
  );

  it("opens nothing when the file is no longer wanted once it was read", async () => {
    let wanted = true;
    const opening = files.open("/x", () => wanted);
    await fake.settle();
    wanted = false;
    await answerRead({ done: true, text: "one", modifiedMs: 5 });
    expect(await opening).toBe(false);
    expect(fake.shown).toBe("*shell* box");
  });

  it("does not show a file that is no longer wanted once its language is loaded", async () => {
    let wanted = true;
    const create = textBuffers.createTextBuffer;
    const slowLanguage = vi.spyOn(textBuffers, "createTextBuffer");
    slowLanguage.mockImplementation(async (editor, spec) => {
      const buffer = await create(editor, spec);
      wanted = false;
      return buffer;
    });
    const opening = files.open("/x", () => wanted);
    await answerRead({ done: true, text: "one", modifiedMs: 5 });
    expect(await opening).toBe(false);
    slowLanguage.mockRestore();
    expect(fake.shown).toBe("*shell* box");
  });

  it("shows the buffer that came to visit the file while it was read", async () => {
    const opening = files.open("/x", () => true);
    await fake.settle();
    const spec = { path: "/x", text: "draft", savedText: "one" };
    const draft = await textBuffers.createTextBuffer(fake.editor, spec);
    await answerRead({ done: true, text: "one", modifiedMs: 5 });
    expect(await opening).toBe(true);
    expect(fake.editor.current).toBe(draft);
    expect(fake.editor.buffers.filter(({ path }) => path === "/x")).toHaveLength(1);
  });
});

describe("the hooks of a file", () => {
  const lisp = (source: string) => fake.editor.lisp.evaluateSource(source, "test");
  const read: TextReading = { done: true, text: "one", modifiedMs: 5 };

  it("find-file-hook runs once when C-x C-f and Files open one file during a slow read", async () => {
    await lisp("(defvar runs 0) (add-hook 'find-file-hook (lambda () (setq runs (1+ runs))))");
    const byName = fake.editor.runCommand("find-file", ["/x"]);
    await fake.settle();
    const first = fake.asked("readTextFile");
    const fromFiles = files.open("/x", () => true);
    await fake.settle();
    const second = fake.asked("readTextFile");
    for (const { requestId } of [first, second]) {
      await fake.receive({ type: "textFileRead", requestId, reading: read });
    }
    await Promise.all([byName, fromFiles]);
    expect(await lisp("runs")).toBe(1);
  });

  it("find-file-hook runs once for a file whose first open was given up", async () => {
    await lisp("(defvar runs 0) (add-hook 'find-file-hook (lambda () (setq runs (1+ runs))))");
    const create = textBuffers.createTextBuffer;
    const languageLoads = Promise.withResolvers<void>();
    const slowLanguage = vi.spyOn(textBuffers, "createTextBuffer");
    onTestFinished(() => slowLanguage.mockRestore());
    slowLanguage.mockImplementation(async (editor, spec) => {
      const buffer = await create(editor, spec);
      await languageLoads.promise;
      return buffer;
    });
    let wanted = true;
    const givenUp = files.open("/x", () => wanted);
    await answerRead(read);
    wanted = false;
    expect(await files.open("/x", () => true)).toBe(true);
    languageLoads.resolve();
    expect(await givenUp).toBe(false);
    expect(await lisp("runs")).toBe(1);
  });

  it("after-save-hook is told the buffer that was saved, not the one on screen", async () => {
    await lisp(`(defvar saved-name nil)
      (add-hook 'after-save-hook (lambda (saved) (setq saved-name (buffer-name saved))))`);
    const opening = files.open("/x.txt", () => true);
    await answerRead(read);
    await opening;
    (fake.editor.current!.content as TextBuffer).insertAtPoint("typed ");
    const saving = fake.editor.runCommand("save-buffer");
    await fake.settle();
    fake.buffers.showSession();
    const { requestId } = fake.asked("writeTextFile");
    const writing = { done: true, modifiedMs: 6 } as const;
    await fake.receive({ type: "textFileWritten", requestId, writing });
    await saving;
    expect(fake.shown).toBe("*shell* box");
    expect(await lisp("saved-name")).toBe("x.txt");
  });
});

describe("text kept over a reload", () => {
  const saved = { name: "x", mode: "text-mode", path: "/x", point: 0 };

  function storing(entry: object): SessionStore {
    const session = { buffers: [{ kind: "text", saved: entry }], current: 0 };
    localStorage.setItem("web-shell.buffers", JSON.stringify(session));
    return new SavedBuffers();
  }

  function stored(): unknown[] {
    const { buffers } = new SavedBuffers().load()!;
    return buffers.map((entry) => entry.saved);
  }

  async function openFromDisk(text: string) {
    const opening = files.open("/x", () => true);
    await answerRead({ done: true, text, modifiedMs: 9 });
    await opening;
  }

  it("goes into the file when that was opened before the text came back", async () => {
    await startWith(storing({ ...saved, text: "draft\r\n", modifiedMs: 5 }));
    await openFromDisk("on disk\r\n");
    await fake.editor.restoreSession();
    const text = fake.editor.current!.content as TextBuffer;
    expect(text.fileText()).toBe("draft\r\n");
    expect(text.modifiedMs).toBe(5);
    expect(fake.editor.current!.modified).toBe(true);
  });

  it("keeps a draft modified when only its line endings differ", async () => {
    await startWith(storing({ ...saved, text: "a\nb", modifiedMs: 5 }));
    await openFromDisk("a\r\nb");
    await fake.editor.restoreSession();
    const text = fake.editor.current!.content as TextBuffer;
    expect(text.modified).toBe(true);
    expect(text.fileText()).toBe("a\nb");
  });

  it("stays in the browser when the file is open with other unsaved text", async () => {
    await startWith(storing({ ...saved, text: "draft", modifiedMs: 5 }));
    await openFromDisk("on disk");
    (fake.editor.current!.content as TextBuffer).replaceAll("typed since");
    await fake.editor.restoreSession();
    expect((fake.editor.current!.content as TextBuffer).text()).toBe("typed since");
    expect(fake.editor.messages.at(-1)).toContain("x did not come back");
    expect(stored()).toContainEqual(expect.objectContaining({ text: "draft" }));
  });

  it.each([
    ["stays for the next reload", {}, false],
    ["comes back with its unsaved text", { text: "draft" }, true],
  ])("a file of a machine that is not connected %s", async (_, unsaved, isOpen) => {
    await startWith(storing({ ...saved, path: "/far:/x", ...unsaved }));
    const restoring = fake.editor.restoreSession();
    await answerRead({ done: false, failure: "notConnected" });
    await restoring;
    expect(fake.editor.bufferVisiting("/far:/x") !== undefined).toBe(isOpen);
    expect(stored()).toHaveLength(1);
  });

  describe("in the init file shown as a diagram", () => {
    const path = "/home/me/.config/web-shell/init.lisp";
    const init = { name: "init.lisp", mode: "init-diagram-mode", path, point: 0 };

    function storingBehindAnother(entry: object): SessionStore {
      const other = { name: "draft", mode: "text-mode", point: 0, text: "draft" };
      const buffers = [other, entry].map((each) => ({ kind: "text", saved: each }));
      localStorage.setItem("web-shell.buffers", JSON.stringify({ buffers, current: 0 }));
      return new SavedBuffers();
    }

    function initBuffer() {
      return fake.editor.bufferVisiting(path)!;
    }

    it.each([
      ["its text from disk", {}, "(on-disk)"],
      ["its unsaved text", { text: "(unsaved)", modifiedMs: 5 }, "(unsaved)"],
    ])("comes back as one with %s", async (_, unsaved, expected) => {
      await startWith(storingBehindAnother({ ...init, ...unsaved }));
      const restoring = fake.editor.restoreSession();
      await answerRead({ done: true, text: "(on-disk)", modifiedMs: 5 });
      await restoring;
      expect(fake.shown).toBe("draft");
      expect(initBuffer()).toMatchObject({ view: "diagram", mode: "init-diagram-mode" });
      expect((initBuffer().content as TextBuffer).text()).toBe(expected);
      fake.editor.show(initBuffer());
      const row = fake.editor.touchRow.map(({ label }) => label);
      expect(row.slice(0, 2)).toEqual(["Text", expect.not.stringMatching("Load")]);
      await fake.editor.runCommand("diagram-show-text");
      expect(initBuffer()).toMatchObject({ view: "text", mode: "init-file-mode" });
    });
  });

  it("brings the style back that was used last", async () => {
    localStorage.clear();
    await startWith();
    await fake.editor.runCommand("diagram-cycle-style");
    await fake.editor.runCommand("diagram-cycle-style");
    await startWith();
    expect(fake.editor.lisp.variable("diagram-style")).toBe(intern("tree"));
  });

  it("has the style flow when what is stored is not a style", async () => {
    localStorage.setItem("web-shell.diagram-style", "nonsense");
    await startWith();
    expect(fake.editor.lisp.variable("diagram-style")).toBe(intern("flow"));
  });
});

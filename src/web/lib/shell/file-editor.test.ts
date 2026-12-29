import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TextReading } from "../../../shared/text-files";
import type { SessionStore } from "../kernel";
import { TextBuffer } from "../text";
import * as textBuffers from "../text/text-buffers";
import { box, FakeShell, far, sessionOn } from "./fake-shell";
import { installFileEditor, type FileEditor } from "./file-editor";
import { SavedBuffers } from "./saved-buffers";

let fake: FakeShell;
let files: FileEditor;

beforeEach(() => startWith());

async function startWith(session?: SessionStore) {
  fake?.stop();
  fake = await FakeShell.with([sessionOn(box, "s1")], { session });
  files = await installFileEditor(fake.editor, {
    connection: fake.connection,
    targets: () => [box, far],
  });
}

afterEach(() => fake.stop());

async function answerRead(reading: TextReading): Promise<void> {
  await fake.settle();
  const { requestId } = fake.asked("readTextFile");
  await fake.receive({ type: "textFileRead", requestId, reading });
}

describe("the editor of files", () => {
  it("brings the view of a text buffer", () => {
    expect(Object.keys(files.views)).toEqual(["text"]);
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
});

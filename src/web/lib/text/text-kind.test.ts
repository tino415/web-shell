import { describe, expect, it } from "vitest";
import { createFakeEditor } from "./fake-editor";
import { createFakeMachine, refuse } from "./fake-machine";
import { showPoint } from "./test-text";
import { TextBuffer } from "./text-buffer.svelte";
import { createTextBuffer } from "./text-buffers";
import { saveBuffer } from "./file-commands";
import { receiveKey, restoreText, savedText, savedTextLimit, textBufferKind } from "./text-kind";

describe("receiveKey", () => {
  async function bufferWith(text: string, point: number) {
    const fake = createFakeEditor();
    const buffer = await createTextBuffer(fake.editor, { name: "t", text, point });
    return { fake, buffer, content: buffer.content as TextBuffer };
  }

  it.each([
    ["x", "ab|", "abx|"],
    ["SPC", "ab|", "ab |"],
    ["RET", "a|b", "a\n|b"],
    ["TAB", "|a", "\t|a"],
    ["DEL", "ab|", "a|"],
    ["<delete>", "|ab", "|b"],
    ["<left>", "ab|", "a|b"],
    ["<right>", "|ab", "a|b"],
    ["<up>", "a\nb|", "a|\nb"],
    ["<down>", "|a\nb", "a\n|b"],
    ["<home>", "ab|", "|ab"],
    ["<end>", "|ab", "ab|"],
    ["<prior>", "a\nb|", "a|\nb"],
    ["<next>", "|a\nb", "a\n|b"],
  ])("%s", async (stroke, marked, expected) => {
    const { fake, buffer, content } = await bufferWith(
      marked.replace("|", ""),
      marked.indexOf("|"),
    );
    expect(receiveKey(fake.editor, buffer, stroke)).toBe(true);
    expect(showPoint(content)).toBe(expected);
  });

  it("leaves chords and read-only edits to others", async () => {
    const { fake, buffer, content } = await bufferWith("ab", 1);
    expect(receiveKey(fake.editor, buffer, "C-q")).toBe(false);
    buffer.readOnly = true;
    expect(receiveKey(fake.editor, buffer, "x")).toBe(false);
    expect(receiveKey(fake.editor, buffer, "DEL")).toBe(false);
    expect(receiveKey(fake.editor, buffer, "<right>")).toBe(true);
    expect(content.text()).toBe("ab");
  });

  it.each([
    ["x", 1],
    ["DEL", 1],
    ["<left>", 0],
  ])("clears the last message for %s %i times", async (stroke, clears) => {
    const { fake, buffer } = await bufferWith("ab", 2);
    receiveKey(fake.editor, buffer, stroke);
    expect(fake.echoClears).toBe(clears);
  });

  it("reports a key that cannot act", async () => {
    const { fake, buffer } = await bufferWith("", 0);
    expect(receiveKey(fake.editor, buffer, "DEL")).toBe(true);
    expect(fake.reports).toHaveLength(1);
  });
});

describe("saved and restore", () => {
  it("keeps the path and point of a saved file, and the text of a changed one", async () => {
    const fake = createFakeEditor();
    const buffer = await createTextBuffer(fake.editor, { path: "/p/a.md", text: "abc", point: 2 });
    expect(savedText(buffer)).toEqual({
      name: "a.md",
      mode: "markdown-mode",
      path: "/p/a.md",
      point: 2,
    });
    (buffer.content as TextBuffer).insertAtPoint("X");
    expect(savedText(buffer)).toMatchObject({ path: "/p/a.md", point: 3, text: "abXc" });
  });

  it("keeps the text of a buffer with no file, under the size limit only", async () => {
    const fake = createFakeEditor();
    const small = await createTextBuffer(fake.editor, { name: "*scratch*", text: "hi" });
    expect(savedText(small)?.text).toBe("hi");
    const large = await createTextBuffer(fake.editor, {
      name: "big",
      text: "x".repeat(savedTextLimit),
    });
    expect(savedText(large)?.text).toBeUndefined();
  });

  it("reads the file again and puts unsaved text back as modified", async () => {
    const fake = createFakeEditor();
    const server = createFakeMachine();
    server.answer("/api/files/read", () => ({ path: "/p/a", text: "disk", modifiedMs: 3 }));
    const clean = await restoreText(fake.editor, server.machine, {
      name: "a",
      mode: "text-mode",
      path: "/p/a",
      point: 2,
    });
    expect((clean!.content as TextBuffer).text()).toBe("disk");
    expect(clean!.modified).toBe(false);
    fake.buffers.length = 0;
    const changed = await restoreText(fake.editor, server.machine, {
      name: "a",
      mode: "text-mode",
      path: "/p/a",
      point: 1,
      text: "edited",
      modifiedMs: 2,
    });
    const content = changed!.content as TextBuffer;
    expect(content.text()).toBe("edited");
    expect(content.point).toBe(1);
    expect(changed!.modified).toBe(true);
    expect(content.modifiedMs).toBe(2);
  });

  it("saves restored edits against the file they were based on, so a change on disk is asked about", async () => {
    const fake = createFakeEditor();
    const server = createFakeMachine();
    const buffer = await createTextBuffer(fake.editor, {
      path: "/p/a",
      text: "disk",
      modifiedMs: 2,
    });
    (buffer.content as TextBuffer).insertAtPoint("edit ");
    const saved = savedText(buffer);
    fake.buffers.length = 0;
    server.answer("/api/files/read", () => ({ path: "/p/a", text: "changed", modifiedMs: 9 }));
    const restored = await restoreText(fake.editor, server.machine, saved);
    server.answer("/api/files/write", refuse("changed-on-disk", "Changed."));
    const questions: unknown[] = [];
    fake.lispFunctions.set("y-or-n-p", (question) => {
      questions.push(question);
      return null;
    });
    await saveBuffer(
      { editor: fake.editor, machine: server.machine },
      {
        editor: fake.editor,
        buffer: restored!,
        text: restored!.content as TextBuffer,
      },
    );
    expect(server.calls.at(-1)?.request).toMatchObject({ expectedModifiedMs: 2 });
    expect(questions).toEqual(["a changed on disk; save anyway? "]);
    expect(fake.messages.at(-1)).toBe("Not saved");
  });

  it("tells once that a modified buffer is too large to keep over a reload", async () => {
    const fake = createFakeEditor();
    const server = createFakeMachine();
    const kind = textBufferKind(fake.editor, server.machine);
    const buffer = await createTextBuffer(fake.editor, { path: "/p/big", text: "" });
    (buffer.content as TextBuffer).insertAtPoint("x".repeat(savedTextLimit));
    expect(kind.saved!(buffer)).not.toHaveProperty("text");
    kind.saved!(buffer);
    expect(fake.messages).toEqual(["big is too large to keep its unsaved text over a reload"]);
  });

  it("drops a file that is gone and had no unsaved text, keeps one that had", async () => {
    const fake = createFakeEditor();
    const server = createFakeMachine();
    server.answer("/api/files/read", refuse("not-found", "Missing."));
    const saved = { name: "a", mode: "text-mode", path: "/p/a", point: 0 };
    expect(await restoreText(fake.editor, server.machine, saved)).toBeUndefined();
    const kept = await restoreText(fake.editor, server.machine, { ...saved, text: "draft" });
    expect((kept!.content as TextBuffer).text()).toBe("draft");
    expect(kept!.modified).toBe(true);
  });

  it("puts unsaved text back when the server refuses to read its file, and says why", async () => {
    const fake = createFakeEditor();
    const server = createFakeMachine();
    server.answer("/api/files/read", refuse("too-large", "The file is over 4 MB."));
    const saved = { name: "a", mode: "text-mode", path: "/p/a", point: 0, text: "draft" };
    const kept = await restoreText(fake.editor, server.machine, { ...saved, modifiedMs: 2 });
    expect((kept!.content as TextBuffer).text()).toBe("draft");
    expect(kept!.modified).toBe(true);
    expect((kept!.content as TextBuffer).modifiedMs).toBe(2);
    expect(fake.messages).toEqual(["/p/a was not read: The file is over 4 MB."]);
  });

  it("drops a file the server refuses to read when it had no unsaved text, and says why", async () => {
    const fake = createFakeEditor();
    const server = createFakeMachine();
    server.answer("/api/files/read", refuse("binary", "The file is not text."));
    const saved = { name: "a", mode: "text-mode", path: "/p/a", point: 0 };
    expect(await restoreText(fake.editor, server.machine, saved)).toBeUndefined();
    expect(fake.messages).toEqual(["/p/a was not read: The file is not text."]);
  });

  it.each(["unreachable", "logged-out"] as const)(
    "fails when the server is %s, so the session keeps the buffer for the next reload",
    async (code) => {
      const fake = createFakeEditor();
      const server = createFakeMachine();
      server.answer("/api/files/read", refuse(code, "No answer."));
      const saved = { name: "a", mode: "text-mode", path: "/p/a", point: 0, text: "draft" };
      await expect(restoreText(fake.editor, server.machine, saved)).rejects.toThrow("No answer.");
    },
  );

  it("restores a buffer with no file from its text", async () => {
    const fake = createFakeEditor();
    const server = createFakeMachine();
    const restored = await restoreText(fake.editor, server.machine, {
      name: "*scratch*",
      mode: "lisp-mode",
      point: 1,
      text: "()",
    });
    expect(restored).toMatchObject({ name: "*scratch*", mode: "lisp-mode" });
    expect(server.calls).toEqual([]);
  });
});

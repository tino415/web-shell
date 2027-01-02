import { flushSync } from "svelte";
import { describe, expect, it } from "vitest";
import { createEditor } from "./start";
import {
  answer,
  editorWithBuffers,
  evaluate,
  FakeKind,
  MemorySession,
  minibufferOpens,
} from "./test-support";
import { list } from "../lisp/values";

function names(editor: { buffers: readonly { name: string }[] }): string[] {
  return editor.buffers.map((buffer) => buffer.name);
}

describe("buffers", () => {
  it("appends a created buffer with a unique name and does not show it", () => {
    const { editor } = editorWithBuffers("notes.txt");
    const second = editor.createBuffer({
      kind: "fake",
      name: "notes.txt",
      mode: "fundamental-mode",
      content: 1,
    });
    const third = editor.createBuffer({
      kind: "fake",
      name: "notes.txt",
      mode: "fundamental-mode",
      content: 2,
    });
    expect(names(editor)).toEqual(["notes.txt", "notes.txt<2>", "notes.txt<3>"]);
    expect(editor.current?.name).toBe("notes.txt");
    expect(second.content).toBe(1);
    expect(third.id).not.toBe(second.id);
  });

  it("gives the view the kind's name unless the spec names one", () => {
    const { editor } = editorWithBuffers();
    expect(editor.createBuffer({ kind: "fake", name: "a", mode: "m", content: null }).view).toBe(
      "fake",
    );
    expect(
      editor.createBuffer({ kind: "fake", name: "b", mode: "m", content: null, view: "diagram" })
        .view,
    ).toBe("diagram");
  });

  it("takes the directory from the spec, else the path, else the current buffer, else ~", () => {
    const editor = createEditor();
    const spec = { kind: "fake", mode: "m", content: null };
    expect(editor.createBuffer({ ...spec, name: "a" }).directory).toBe("~");
    expect(editor.createBuffer({ ...spec, name: "b", directory: "/srv" }).directory).toBe("/srv");
    const visiting = editor.createBuffer({ ...spec, name: "c", path: "/home/me/notes.txt" });
    expect(visiting.directory).toBe("/home/me");
    expect(editor.createBuffer({ ...spec, name: "d", path: "/top.txt" }).directory).toBe("/");
    editor.show(visiting);
    expect(editor.createBuffer({ ...spec, name: "e" }).directory).toBe("/home/me");
  });

  it("moves a shown buffer to the front and makes it current", () => {
    const { editor } = editorWithBuffers("a", "b", "c");
    editor.show(editor.bufferNamed("c")!);
    expect(names(editor)).toEqual(["c", "a", "b"]);
    expect(editor.current?.name).toBe("c");
  });

  it("kills a buffer, tells its kind and makes the next one current", () => {
    const { editor, kind } = editorWithBuffers("a", "b", "c");
    const a = editor.bufferNamed("a")!;
    editor.kill(a);
    expect(names(editor)).toEqual(["b", "c"]);
    expect(editor.current?.name).toBe("b");
    expect(kind.killedBuffers).toEqual([a]);
  });

  it("keeps the current buffer when another is killed, and has none after the last", () => {
    const { editor } = editorWithBuffers("a", "b");
    editor.kill(editor.bufferNamed("b")!);
    expect(editor.current?.name).toBe("a");
    editor.kill(editor.bufferNamed("a")!);
    expect(editor.current).toBeUndefined();
    expect(editor.buffers).toEqual([]);
  });

  it("finds a buffer by name and by the path it visits", () => {
    const { editor } = editorWithBuffers("a");
    const visiting = editor.createBuffer({
      kind: "fake",
      name: "x",
      mode: "m",
      content: null,
      path: "/x.txt",
    });
    expect(editor.bufferNamed("a")?.name).toBe("a");
    expect(editor.bufferNamed("zz")).toBeUndefined();
    expect(editor.bufferVisiting("/x.txt")).toBe(visiting);
    expect(editor.bufferVisiting("/y.txt")).toBeUndefined();
  });

  it("saves the session after every create, show and kill", () => {
    const session = new MemorySession();
    const editor = createEditor({ session });
    editor.registerBufferKind(new FakeKind("fake", editor));
    const buffer = editor.createBuffer({ kind: "fake", name: "a", mode: "m", content: null });
    expect(session.saves).toBe(1);
    editor.show(buffer);
    expect(session.session).toEqual({
      buffers: [{ kind: "fake", saved: { name: "a" } }],
      current: 0,
    });
    editor.kill(buffer);
    expect(session.saves).toBe(3);
    expect(session.session).toEqual({ buffers: [], current: -1 });
  });

  it("is reactive: the list, the current buffer and a buffer's fields", () => {
    const { editor } = editorWithBuffers("a");
    const seen: string[] = [];
    const stop = $effect.root(() => {
      $effect(() => {
        seen.push(`${editor.current?.name}:${editor.current?.modified}:${names(editor).join(",")}`);
      });
    });
    flushSync();
    editor.createBuffer({ kind: "fake", name: "b", mode: "m", content: null });
    flushSync();
    editor.current!.modified = true;
    flushSync();
    editor.show(editor.bufferNamed("b")!);
    flushSync();
    stop();
    expect(seen).toEqual(["a:false:a", "a:false:a,b", "a:true:a,b", "b:false:b,a"]);
  });
});

describe("buffer functions in Lisp", () => {
  it("answer about the current buffer or the one given", async () => {
    const { editor } = editorWithBuffers("a", "b");
    editor.bufferNamed("b")!.path = "/b.txt";
    expect(await evaluate(editor, "(buffer-name)")).toBe("a");
    expect(await evaluate(editor, '(buffer-file-name (get-buffer "b"))')).toBe("/b.txt");
    expect(await evaluate(editor, "(buffer-file-name)")).toBeNull();
    expect(await evaluate(editor, "(symbol-name (buffer-kind))")).toBe("fake");
    expect(await evaluate(editor, "(symbol-name (buffer-mode))")).toBe("fundamental-mode");
    expect(await evaluate(editor, "(eq (current-buffer) (car (buffer-list)))")).toBe(true);
    expect(await evaluate(editor, '(get-buffer "none")')).toBeNull();
  });

  it("change the modified flag, the name, the mode and the locals", async () => {
    const { editor } = editorWithBuffers("a", "b");
    editor.defineMode({ name: "text-mode" });
    await evaluate(editor, "(set-buffer-modified-p t)");
    expect(await evaluate(editor, "(buffer-modified-p)")).toBe(true);
    await evaluate(editor, '(rename-buffer "renamed")');
    expect(editor.current?.name).toBe("renamed");
    await expect(evaluate(editor, '(rename-buffer "b")')).rejects.toThrow(
      "Buffer name b is in use",
    );
    await evaluate(editor, "(set-mode 'text-mode)");
    expect(editor.current?.mode).toBe("text-mode");
    await expect(evaluate(editor, "(set-mode 'nope-mode)")).rejects.toThrow(
      "Unknown mode: nope-mode",
    );
    await evaluate(editor, "(set-buffer-local 'tab-width 4)");
    expect(await evaluate(editor, "(buffer-local-value 'tab-width)")).toBe(4);
    expect(await evaluate(editor, '(buffer-local-value \'tab-width (get-buffer "b"))')).toBeNull();
  });

  it("runs the mode hook when the mode is set", async () => {
    const { editor } = editorWithBuffers("a");
    editor.defineMode({ name: "text-mode" });
    await evaluate(
      editor,
      "(defvar seen nil) (add-hook 'text-mode-hook (lambda () (setq seen (buffer-name))))",
    );
    await evaluate(editor, "(set-mode 'text-mode)");
    expect(await evaluate(editor, "seen")).toBe("a");
  });

  it("read and set default-directory through the current buffer", async () => {
    const { editor } = editorWithBuffers("a");
    editor.current!.directory = "/srv";
    expect(await evaluate(editor, "default-directory")).toBe("/srv");
    await evaluate(editor, '(setq default-directory "/tmp/x")');
    expect(editor.current?.directory).toBe("/tmp/x");
    expect(await evaluate(createEditor(), "default-directory")).toBe("~");
  });

  it("answer nil without a buffer, and a change without one is an error", async () => {
    const editor = createEditor();
    expect(await evaluate(editor, "(buffer-name)")).toBeNull();
    expect(await evaluate(editor, "(current-buffer)")).toBeNull();
    await expect(evaluate(editor, "(set-buffer-modified-p t)")).rejects.toThrow(
      "No current buffer",
    );
  });
});

describe("buffer commands", () => {
  it("switch-to-buffer shows the buffer named", async () => {
    const { editor } = editorWithBuffers("a", "b");
    await editor.runCommand("switch-to-buffer", ["b"]);
    expect(editor.current?.name).toBe("b");
    await editor.runCommand("switch-to-buffer", ["none"]);
    expect(editor.echo).toBe('No buffer named "none"');
  });

  it("switch-to-next-buffer and switch-to-previous-buffer walk the whole list", async () => {
    const { editor } = editorWithBuffers("a", "b", "c");
    const walk: string[] = [];
    for (let step = 0; step < 3; step++) {
      await editor.runCommand("switch-to-next-buffer");
      walk.push(editor.current!.name);
    }
    expect(walk).toEqual(["b", "c", "a"]);
    expect(names(editor)).toEqual(["a", "b", "c"]);
    const back: string[] = [];
    for (let step = 0; step < 3; step++) {
      await editor.runCommand("switch-to-previous-buffer");
      back.push(editor.current!.name);
    }
    expect(back).toEqual(["c", "b", "a"]);
  });

  it("close-buffer kills the current buffer at once when it is not modified", async () => {
    const { editor } = editorWithBuffers("a", "b");
    await editor.runCommand("close-buffer");
    expect(names(editor)).toEqual(["b"]);
  });

  const named = (...buffers: string[]) => [list(...buffers)];

  it("close-buffers asks once for three buffers of which two are doubtful, and a no closes none", async () => {
    const { editor } = editorWithBuffers("a", "b", "c", "d");
    for (const name of ["a", "c"]) editor.bufferNamed(name)!.modified = true;
    const before = names(editor);
    const refused = editor.runCommand("close-buffers", named("a", "b", "c"));
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.prompt).toBe(
      "Close 3 buffers? 2 lose changes or end a program. (y or n) ",
    );
    await answer(editor, "n");
    await refused;
    expect(names(editor)).toEqual(before);

    const allowed = editor.runCommand("close-buffers", named("a", "b", "c"));
    await answer(editor, "y");
    await allowed;
    expect(names(editor)).toEqual(["d"]);
  });

  it("close-buffers asks the one doubtful buffer's own question, and none without doubt", async () => {
    const { editor } = editorWithBuffers("a", "b", "c");
    await editor.runCommand("close-buffers", named("a"));
    expect(names(editor)).not.toContain("a");
    editor.bufferNamed("b")!.modified = true;
    const closing = editor.runCommand("close-buffers", named("b", "c"));
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.prompt).toBe("Buffer b modified; kill anyway? (y or n) ");
    await answer(editor, "y");
    await closing;
    expect(names(editor)).toEqual([]);
  });

  it("close-buffers takes buffers for names, and closes none for an empty list", async () => {
    const { editor } = editorWithBuffers("a", "b");
    await editor.runCommand("close-buffers", [null]);
    expect(names(editor)).toEqual(["a", "b"]);
    await editor.runCommand("close-buffers", [editor.bufferNamed("a") as never]);
    expect(names(editor)).toEqual(["b"]);
  });

  it("close-buffers asks again when another buffer became doubtful during its question", async () => {
    const { editor } = editorWithBuffers("a", "b");
    editor.bufferNamed("a")!.modified = true;
    const closing = editor.runCommand("close-buffers", named("a", "b"));
    await minibufferOpens(editor);
    editor.bufferNamed("b")!.modified = true;
    await answer(editor, "y");
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.prompt).toBe(
      "Close 2 buffers? 2 lose changes or end a program. (y or n) ",
    );
    await answer(editor, "n");
    await closing;
    expect(names(editor)).toEqual(["a", "b"]);
  });

  it("the state of a buffer is its kind's word, else that it is not saved", () => {
    const { editor } = editorWithBuffers("a");
    const [a] = editor.buffers;
    expect(editor.stateOf(a!)).toBeUndefined();
    a!.modified = true;
    expect(editor.stateOf(a!)).toBe("not saved");
    editor.registerBufferKind({ kind: a!.kind, state: () => "running" });
    expect(editor.stateOf(a!)).toBe("running");
  });
});

import { describe, expect, it, vi } from "vitest";
import type { Feature } from "./contract";
import defaultsSource from "./defaults.lisp?raw";
import { createEditor, startEditor } from "./start";
import { evaluate, FakeKind, MemorySession, settle } from "./test-support";

describe("the echo area", () => {
  it("message sets the echo area and keeps at most 500 messages", () => {
    const editor = createEditor();
    for (let index = 0; index < 501; index++) editor.message(`line ${index}`);
    expect(editor.echo).toBe("line 500");
    expect(editor.messages).toHaveLength(500);
    expect(editor.messages[0]).toBe("line 1");
  });

  it("message in Lisp formats its arguments and returns the text", async () => {
    const editor = createEditor();
    expect(await evaluate(editor, '(message "%s has %d lines" "notes" 3)')).toBe(
      "notes has 3 lines",
    );
    expect(editor.echo).toBe("notes has 3 lines");
    expect(editor.messages).toEqual(["notes has 3 lines"]);
  });

  it("report does what a failed command does", () => {
    const editor = createEditor();
    editor.report(new Error("broken"));
    expect(editor.echo).toBe("broken");
    expect(editor.messages).toEqual(["broken"]);
  });
});

describe("the kill ring", () => {
  it("is offered to Lisp and writes the clipboard", async () => {
    const clipboard: string[] = [];
    const editor = createEditor({ writeClipboard: (text) => clipboard.push(text) });
    await evaluate(editor, '(kill-new "one") (kill-new "two")');
    expect(clipboard).toEqual(["one", "two"]);
    expect(await evaluate(editor, "(current-kill)")).toBe("two");
    expect(await evaluate(editor, "(current-kill 1)")).toBe("one");
    expect(editor.killRing.current()).toBe("one");
  });
});

describe("hooks", () => {
  it("add-hook defines the hook and runHook calls each function with the arguments", async () => {
    const editor = createEditor();
    await evaluate(
      editor,
      `(defvar calls nil)
       (defun first-hook (x) (setq calls (cons (list 'first x) calls)))
       (add-hook 'after-save-hook #'first-hook)
       (add-hook 'after-save-hook (lambda (x) (setq calls (cons (list 'second x) calls))))
       (add-hook 'after-save-hook #'first-hook)`,
    );
    await editor.runHook("after-save-hook", "notes");
    expect(await evaluate(editor, '(equal calls \'((first "notes") (second "notes")))')).toBe(true);
  });

  it("reports a failing function and still runs the others", async () => {
    const editor = createEditor();
    await evaluate(
      editor,
      `(defvar ran nil)
       (add-hook 'some-hook (lambda () (error "hook broke")))
       (add-hook 'some-hook (lambda () (setq ran t)) t)`,
    );
    await editor.runHook("some-hook");
    expect(editor.messages).toEqual(["hook broke"]);
    expect(await evaluate(editor, "ran")).toBe(true);
  });

  it("remove-hook takes a function out, run-hooks runs hooks by name, an unbound hook is nothing", async () => {
    const editor = createEditor();
    await evaluate(
      editor,
      `(defvar count 0)
       (defun bump () (setq count (1+ count)))
       (add-hook 'a-hook #'bump)
       (add-hook 'b-hook #'bump)
       (run-hooks 'a-hook 'b-hook 'unbound-hook)
       (remove-hook 'a-hook #'bump)
       (run-hooks 'a-hook)`,
    );
    expect(await evaluate(editor, "count")).toBe(2);
    await expect(editor.runHook("never-defined-hook")).resolves.toBeUndefined();
  });
});

describe("the session", () => {
  it("saves each buffer through its kind and restores them, showing the one that was current", async () => {
    const session = new MemorySession();
    const first = createEditor({ session });
    first.registerBufferKind(new FakeKind("fake", first));
    first.registerBufferKind({ kind: "plain" });
    for (const name of ["one", "unsaved", "two"]) {
      first.createBuffer({ kind: "fake", name, mode: "m", content: null });
    }
    first.createBuffer({ kind: "plain", name: "no saving", mode: "m", content: null });
    first.show(first.bufferNamed("two")!);
    expect(session.session).toEqual({
      buffers: [
        { kind: "fake", saved: { name: "two" } },
        { kind: "fake", saved: { name: "one" } },
      ],
      current: 0,
    });

    const second = createEditor({ session });
    second.registerBufferKind(new FakeKind("fake", second));
    await second.restoreSession();
    expect(second.buffers.map((buffer) => buffer.name)).toEqual(["two", "one"]);
    expect(second.current?.name).toBe("two");
  });

  it("names a buffer that does not restore, goes on, and keeps its entry for the next reload", async () => {
    const session = new MemorySession({
      buffers: [
        { kind: "fake", saved: { name: "broken" } },
        { kind: "unknown", saved: {} },
        { kind: "fake", saved: { name: "fine" } },
      ],
      current: 2,
    });
    const editor = createEditor({ session });
    editor.registerBufferKind(new FakeKind("fake", editor));
    await editor.restoreSession();
    expect(editor.messages).toEqual(["broken did not come back: cannot restore broken"]);
    expect(editor.current?.name).toBe("fine");
    expect(session.session).toEqual({
      buffers: [
        { kind: "fake", saved: { name: "fine" } },
        { kind: "fake", saved: { name: "broken" } },
      ],
      current: 0,
    });
  });

  it("does not bring back a buffer closed while the others restore", async () => {
    const session = new MemorySession({
      buffers: [
        { kind: "fake", saved: { name: "closed" } },
        { kind: "slow", saved: { name: "last" } },
      ],
      current: 0,
    });
    const editor = createEditor({ session });
    const lastRestores = Promise.withResolvers<void>();
    editor.registerBufferKind(new FakeKind("fake", editor));
    editor.registerBufferKind({
      kind: "slow",
      restore: async () => {
        await lastRestores.promise;
        return editor.createBuffer({ kind: "slow", name: "last", mode: "m", content: null });
      },
    });
    const restoring = editor.restoreSession();
    await vi.waitFor(() => expect(editor.bufferNamed("closed")).toBeDefined());
    editor.kill(editor.bufferNamed("closed")!);
    lastRestores.resolve();
    await restoring;
    expect(editor.buffers.map((buffer) => buffer.name)).toEqual(["last"]);
  });

  it("keeps the entry of a buffer that did not restore through later saves", async () => {
    const session = new MemorySession({
      buffers: [{ kind: "fake", saved: { name: "broken" } }],
      current: 0,
    });
    const editor = createEditor({ session });
    editor.registerBufferKind(new FakeKind("fake", editor));
    await editor.restoreSession();
    editor.createBuffer({ kind: "fake", name: "new", mode: "m", content: null });
    expect(session.session).toEqual({
      buffers: [
        { kind: "fake", saved: { name: "new" } },
        { kind: "fake", saved: { name: "broken" } },
      ],
      current: -1,
    });
  });

  it("saves the session when asked to keep it, as the page does when it is hidden", async () => {
    const session = new MemorySession();
    const editor = createEditor({ session });
    let name = "before";
    editor.registerBufferKind({ kind: "live", saved: () => ({ name }) });
    editor.createBuffer({ kind: "live", name: "live", mode: "m", content: null });
    name = "typed since";
    editor.keepSession();
    expect(session.session?.buffers).toEqual([{ kind: "live", saved: { name: "typed since" } }]);
  });

  it("does nothing without a saved session", async () => {
    const editor = createEditor({ session: new MemorySession() });
    await editor.restoreSession();
    expect(editor.buffers).toEqual([]);
  });
});

describe("load", () => {
  it("evaluates a source and reports a failure with its origin and line", async () => {
    const editor = createEditor();
    await editor.load('(defvar loaded t)\n(message "fine")\n(car 5)', "init.lisp");
    expect(await evaluate(editor, "loaded")).toBe(true);
    expect(editor.echo).toBe("init.lisp:3: Wrong type argument: listp, 5");
  });

  it("returns the text and the line of a failure, and nothing on success", async () => {
    const editor = createEditor();
    expect(await editor.load('(message "fine")\n(car 5)', "init.lisp")).toEqual({
      text: "init.lisp:2: Wrong type argument: listp, 5",
      line: 2,
      wasQuit: false,
    });
    expect(await editor.load("(defvar loaded t)", "init.lisp")).toBeUndefined();
  });

  it("names the line of a bracket that is never closed, and runs nothing", async () => {
    const editor = createEditor();
    const failure = await editor.load("(defvar loaded t)\n\n(defvar half", "init.lisp");
    expect(failure?.line).toBe(3);
    expect(editor.lisp.isBound("loaded")).toBe(false);
  });

  it("is loading and busy until it ends", async () => {
    const editor = createEditor();
    const during = vi.fn(() => [editor.loading, editor.busy]);
    editor.lisp.defineFunction({ name: "look", doc: "", parameters: [], run: () => void during() });
    await editor.load("(look)", "init.lisp");
    expect(during).toHaveReturnedWith([true, true]);
    expect([editor.loading, editor.busy]).toEqual([false, false]);
    await editor.load("(car 5)", "init.lisp");
    expect([editor.loading, editor.busy]).toEqual([false, false]);
  });

  it("ends by keyboard-quit when its source never does", async () => {
    const editor = createEditor();
    const loading = editor.load("(while t)", "init.lisp");
    await settle();
    await editor.runCommand("keyboard-quit");
    expect(await loading).toEqual({
      text: "init.lisp:1: Quit",
      line: 1,
      wasQuit: true,
    });
    expect(editor.loading).toBe(false);
  });
});

describe("startEditor", () => {
  it("loads defaults.lisp clean and installs the features in order, past a failing one", async () => {
    const installed: string[] = [];
    const feature = (name: string, fails = false): Feature => ({
      name,
      install: async (editor) => {
        installed.push(name);
        if (fails) throw new Error("no server");
      },
    });
    const editor = await startEditor({}, [
      feature("text"),
      feature("files", true),
      feature("terminal"),
    ]);
    expect(installed).toEqual(["text", "files", "terminal"]);
    expect(editor.messages).toEqual(["The feature files did not install: no server"]);
    expect(editor.globalMap.lookup(["C-x", "b"])).toEqual({
      kind: "command",
      command: "switch-to-buffer",
    });
  });

  it("binds the kernel's commands in defaults.lisp", async () => {
    const editor = createEditor();
    await editor.load(defaultsSource, "defaults.lisp");
    expect(editor.messages).toEqual([]);
    const bindings = Object.fromEntries(
      [
        "C-g",
        "M-x",
        "C-x M-x",
        "C-x b",
        "C-x k",
        "C-x <left>",
        "C-x <right>",
        "M-:",
        "C-h k",
        "C-h w",
      ].map((keys) => {
        const found = editor.globalMap.lookup(keys.split(" "));
        return [keys, found.kind === "command" ? found.command : found.kind];
      }),
    );
    expect(bindings).toEqual({
      "C-g": "keyboard-quit",
      "M-x": "execute-extended-command",
      "C-x M-x": "execute-extended-command",
      "C-x b": "switch-to-buffer",
      "C-x k": "kill-buffer",
      "C-x <left>": "previous-buffer",
      "C-x <right>": "next-buffer",
      "M-:": "eval-expression",
      "C-h k": "describe-key",
      "C-h w": "where-is",
    });
    expect(editor.touchRow.map((button) => button.label)).toEqual([
      "ESC",
      "C-x",
      "Command",
      "Buffer",
      "Quit",
    ]);
    await settle();
  });
});

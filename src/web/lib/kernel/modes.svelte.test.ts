import { flushSync } from "svelte";
import { describe, expect, it } from "vitest";
import { whereIs } from "./keymap";
import { formatKeySequence } from "./keys";
import { createEditor } from "./start";
import { editorWithBuffers, evaluate, settle } from "./test-support";

describe("modes", () => {
  it("makes the keymap <name>-map with the parent mode's keymap as its parent", () => {
    const editor = createEditor();
    const text = editor.defineMode({ name: "text-mode" });
    const markdown = editor.defineMode({ name: "markdown-mode", parent: "text-mode" });
    expect(text.keymap.name).toBe("text-mode-map");
    expect(markdown.keymap.parent).toBe(text.keymap);
    expect(editor.keymapNamed("markdown-mode-map")).toBe(markdown.keymap);
    expect(editor.modeNamed("markdown-mode")).toBe(markdown);
  });

  it("labels a mode after its name without -mode, capitalized", () => {
    const editor = createEditor();
    expect(editor.defineMode({ name: "text-mode" }).label).toBe("Text");
    expect(editor.defineMode({ name: "dired", label: "Files" }).label).toBe("Files");
  });

  it("keeps the keymap when a mode is defined again and changes only what is given", () => {
    const editor = createEditor();
    const first = editor.defineMode({
      name: "text-mode",
      label: "Prose",
      touchRow: [{ command: "undo" }],
    });
    first.keymap.bind("C-c C-c", "finish");
    const again = editor.defineMode({ name: "text-mode", isolated: true });
    expect(again.keymap).toBe(first.keymap);
    expect(again.keymap.lookup(["C-c", "C-c"])).toEqual({ kind: "command", command: "finish" });
    expect(again.label).toBe("Prose");
    expect(again.touchRow).toEqual([{ command: "undo" }]);
    expect(again.isolated).toBe(true);
  });

  it("inherits the touch row and isolated from the nearest parent that has them", () => {
    const editor = createEditor();
    editor.defineMode({ name: "base-mode", isolated: true, touchRow: [{ key: "TAB" }] });
    editor.defineMode({ name: "middle-mode", parent: "base-mode" });
    const leaf = editor.defineMode({ name: "leaf-mode", parent: "middle-mode" });
    expect(leaf.touchRow).toEqual([{ key: "TAB" }]);
    expect(leaf.isolated).toBe(true);
    leaf.touchRow = [{ command: "own" }];
    expect(leaf.touchRow).toEqual([{ command: "own" }]);
    expect(
      editor.defineMode({ name: "free-mode", parent: "base-mode", isolated: false }).isolated,
    ).toBe(false);
  });

  it("refuses an unknown parent mode", () => {
    expect(() => createEditor().defineMode({ name: "a-mode", parent: "nope-mode" })).toThrow(
      "Unknown mode: nope-mode",
    );
  });

  it("is defined from Lisp with define-mode", async () => {
    const editor = createEditor();
    await evaluate(
      editor,
      `(define-mode 'shell-mode :label "Shell" :isolated t :touch-row '(save "TAB" "C-c"))
       (define-mode 'remote-shell-mode :parent 'shell-mode)
       (define-key shell-mode-map "C-c C-c" 'interrupt)`,
    );
    const mode = editor.modeNamed("remote-shell-mode")!;
    expect(mode.isolated).toBe(true);
    expect(mode.touchRow).toEqual([{ command: "save" }, { key: "TAB" }, { key: "C-c" }]);
    expect(editor.modeNamed("shell-mode")?.label).toBe("Shell");
    expect(mode.keymap.lookup(["C-c", "C-c"])).toEqual({ kind: "command", command: "interrupt" });
    await expect(evaluate(editor, `(define-mode 'x-mode :touch-row '("C-x C-s"))`)).rejects.toThrow(
      "A touch row key is one key: C-x C-s",
    );
  });
});

describe("keymaps", () => {
  it("defineKeymap makes a Lisp variable holding the keymap, and keeps an existing one", async () => {
    const editor = createEditor();
    const keymap = editor.defineKeymap("my-map", "global-map");
    expect(keymap.parent).toBe(editor.globalMap);
    expect(editor.lisp.variable("my-map")).toBe(keymap);
    expect(editor.defineKeymap("my-map")).toBe(keymap);
    expect(() => editor.defineKeymap("other-map", "nope-map")).toThrow("Unknown keymap: nope-map");
  });

  it("offers global-map, ctl-x-map at C-x, help-map at C-h and minibuffer-map", () => {
    const editor = createEditor();
    expect(editor.globalMap.lookup(["C-x"])).toEqual({
      kind: "prefix",
      keymap: editor.keymapNamed("ctl-x-map"),
    });
    expect(editor.globalMap.lookup(["C-h"])).toEqual({
      kind: "prefix",
      keymap: editor.keymapNamed("help-map"),
    });
    expect(editor.keymapNamed("minibuffer-map")).toBeDefined();
    expect(editor.lisp.variable("global-map")).toBe(editor.globalMap);
  });

  it("are changed from Lisp with define-key, global-set-key, global-unset-key and make-keymap", async () => {
    const editor = createEditor();
    await evaluate(
      editor,
      `(make-keymap 'my-prefix-map)
       (define-key my-prefix-map "a" 'alpha)
       (global-set-key "C-c p" my-prefix-map)
       (global-set-key "C-c q" 'quux)
       (define-key ctl-x-map "C-f" 'open-file)
       (global-set-key (kbd "C-c r") 'rho)
       (global-unset-key "C-c q")`,
    );
    expect(editor.globalMap.lookup(["C-c", "p", "a"])).toEqual({
      kind: "command",
      command: "alpha",
    });
    expect(editor.globalMap.lookup(["C-x", "C-f"])).toEqual({
      kind: "command",
      command: "open-file",
    });
    expect(editor.globalMap.lookup(["C-c", "r"])).toEqual({ kind: "command", command: "rho" });
    expect(editor.globalMap.lookup(["C-c", "q"])).toEqual({ kind: "unbound" });
    await evaluate(editor, `(define-key global-map "C-c r" nil)`);
    expect(editor.globalMap.lookup(["C-c", "r"])).toEqual({ kind: "unbound" });
    await expect(evaluate(editor, `(define-key 'not-a-map "a" 'x)`)).rejects.toThrow("keymapp");
  });

  it("kbd and key-description write keys as the kernel does", async () => {
    const editor = createEditor();
    expect(await evaluate(editor, '(kbd "C-x  C-S")')).toBe("C-x C-S-s");
    expect(await evaluate(editor, '(key-description \'("C-x" "k"))')).toBe("C-x k");
    await expect(evaluate(editor, '(kbd "Hyper-x")')).rejects.toThrow("Malformed key: Hyper-x");
  });
});

describe("activeKeymaps", () => {
  it("is the global map alone without a buffer", () => {
    const editor = createEditor();
    expect(editor.activeKeymaps()).toEqual([editor.globalMap]);
  });

  it("is the buffer's mode keymap, then the global map", () => {
    const { editor } = editorWithBuffers("a");
    expect(editor.activeKeymaps()).toEqual([
      editor.modeNamed("fundamental-mode")!.keymap,
      editor.globalMap,
    ]);
  });

  it("leaves the global map out for an isolated mode", () => {
    const { editor } = editorWithBuffers("a");
    const terminal = editor.defineMode({ name: "term-mode", isolated: true });
    editor.current!.mode = "term-mode";
    expect(editor.activeKeymaps()).toEqual([terminal.keymap]);
  });

  it("is minibuffer-map alone while the minibuffer is open", async () => {
    const { editor } = editorWithBuffers("a");
    const reading = editor.minibuffer.read({ prompt: "> " }).catch(() => "quit");
    expect(editor.activeKeymaps()).toEqual([editor.keymapNamed("minibuffer-map")]);
    editor.minibuffer.quit();
    expect(editor.activeKeymaps()).toHaveLength(2);
    await expect(reading).resolves.toBe("quit");
  });
});

describe("touchRow", () => {
  async function editorWithTouchRow() {
    const { editor, kind } = editorWithBuffers("a");
    await evaluate(
      editor,
      `(defcommand save () :button "Disk" nil)
       (defcommand undo () nil)
       (global-set-key "C-x C-s" 'save)
       (global-set-key "<f2>" 'save)
       (define-mode 'fundamental-mode :touch-row '(save "TAB"))
       (setq touch-row '("ESC" save undo))`,
    );
    return { editor, kind };
  }

  it("is the mode's entries then those of touch-row, without repeats", async () => {
    const { editor } = await editorWithTouchRow();
    expect(editor.touchRow).toEqual([
      { label: "Disk", keys: "<f2>", entry: { command: "save" } },
      { label: "TAB", keys: "", entry: { key: "TAB" } },
      { label: "ESC", keys: "", entry: { key: "ESC" } },
      { label: "Undo", keys: "", entry: { command: "undo" } },
    ]);
  });

  it("is touch-row alone without a buffer", async () => {
    const editor = createEditor();
    await evaluate(editor, `(setq touch-row '("C-x" 1 "bad key"))`);
    expect(editor.touchRow).toEqual([{ label: "C-x", keys: "", entry: { key: "C-x" } }]);
  });

  it("gives a button of touch-row the command its key runs in the buffer", async () => {
    const { editor } = await editorWithTouchRow();
    await evaluate(
      editor,
      `(defcommand quit-here () :button "Quit" nil)
       (global-set-key "C-g" 'quit)
       (define-key fundamental-mode-map "C-g" 'quit-here)
       (setq touch-row '(quit))`,
    );
    expect(editor.touchRow.at(-1)).toEqual({
      label: "Quit",
      keys: "C-g",
      entry: { command: "quit-here" },
    });
  });

  it("runs a command button and presses a key button", async () => {
    const { editor, kind } = await editorWithTouchRow();
    await evaluate(editor, "(defvar saved 0) (defcommand save () (setq saved (1+ saved)))");
    const [save, tab] = editor.touchRow;
    editor.pressTouchButton(save!);
    editor.pressTouchButton(tab!);
    await settle();
    expect(await evaluate(editor, "saved")).toBe(1);
    expect(kind.received).toEqual([[editor.current, "TAB"]]);
  });

  it("shares the global keys with what reads them, which follows a key bound later", () => {
    const editor = createEditor();
    const seen: string[][] = [];
    const stop = $effect.root(() => {
      $effect(() => {
        seen.push(whereIs([editor.globalMap], "wave").map(formatKeySequence));
      });
    });
    flushSync();
    editor.keymapNamed("ctl-x-map")!.bind("j", "wave");
    flushSync();
    stop();
    expect(seen).toEqual([[], ["C-x j"]]);
  });

  it("follows the buffer, the mode, the keymaps and the definitions", async () => {
    const { editor } = await editorWithTouchRow();
    editor.defineMode({ name: "other-mode", touchRow: [{ command: "undo" }] });
    const rows: string[] = [];
    const stop = $effect.root(() => {
      $effect(() => {
        rows.push(editor.touchRow.map((button) => `${button.label}/${button.keys}`).join(" "));
      });
    });
    flushSync();
    editor.globalMap.bind("C-/", "undo");
    flushSync();
    await evaluate(editor, '(defcommand undo () :button "Back" nil)');
    flushSync();
    editor.current!.mode = "other-mode";
    flushSync();
    editor.modeNamed("other-mode")!.touchRow = [];
    flushSync();
    await evaluate(editor, "(setq touch-row nil)");
    flushSync();
    stop();
    expect(rows).toEqual([
      "Disk/<f2> TAB/ ESC/ Undo/",
      "Disk/<f2> TAB/ ESC/ Undo/C-/",
      "Disk/<f2> TAB/ ESC/ Back/C-/",
      "Back/C-/ ESC/ Disk/<f2>",
      "ESC/ Disk/<f2> Back/C-/",
      "",
    ]);
  });
});

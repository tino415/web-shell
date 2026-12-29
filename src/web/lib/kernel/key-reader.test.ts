import { describe, expect, it } from "vitest";
import type { Editor } from "./contract";
import { createEditor } from "./start";
import { editorWithBuffers, evaluate, settle } from "./test-support";

async function withCounter(editor: Editor, name: string, keys: string): Promise<void> {
  await evaluate(
    editor,
    `(defvar ${name}-count 0) (defcommand ${name} () :label "${name} label" (setq ${name}-count (1+ ${name}-count)))`,
  );
  editor.globalMap.bind(keys, name);
}

async function count(editor: Editor, name: string): Promise<unknown> {
  await settle();
  return evaluate(editor, `${name}-count`);
}

describe("pressFromKeyboard", () => {
  it("runs a bound command and answers handled", async () => {
    const editor = createEditor();
    await withCounter(editor, "bump", "C-c b");
    expect(editor.keys.pressFromKeyboard("C-c")).toBe("handled");
    expect(editor.keys.pressFromKeyboard("b")).toBe("handled");
    expect(await count(editor, "bump")).toBe(1);
    expect(editor.keys.pending).toEqual([]);
  });

  it("keeps a prefix open and lists what can follow", async () => {
    const editor = createEditor();
    await withCounter(editor, "bump", "C-c b");
    editor.globalMap.bind("C-c x y", "unknown-command");
    editor.keys.pressFromKeyboard("C-c");
    expect(editor.keys.pending).toEqual(["C-c"]);
    expect(editor.keys.continuations).toEqual([
      { key: "b", label: "bump label", isPrefix: false },
      { key: "x", label: "C-c x", isPrefix: true },
    ]);
  });

  it("names a prefix bound to a named keymap after it", () => {
    const editor = createEditor();
    editor.defineKeymap("my-map").bind("a", "bump");
    editor.globalMap.bindKeymap("C-c m", editor.keymapNamed("my-map")!);
    editor.keys.pressFromKeyboard("C-c");
    expect(editor.keys.continuations).toEqual([{ key: "m", label: "my-map", isPrefix: true }]);
  });

  it("says an unbound key after a prefix is undefined and still handles it", () => {
    const editor = createEditor();
    editor.globalMap.bind("C-x C-s", "save-buffer");
    editor.keys.pressFromKeyboard("C-x");
    expect(editor.keys.pressFromKeyboard("q")).toBe("handled");
    expect(editor.echo).toBe("C-x q is undefined");
    expect(editor.keys.pending).toEqual([]);
    expect(editor.keys.continuations).toEqual([]);
  });

  it("leaves an unbound key with nothing open to the view and keeps the echo area", () => {
    const editor = createEditor();
    editor.message("hello");
    expect(editor.keys.pressFromKeyboard("a")).toBe("unhandled");
    expect(editor.echo).toBe("hello");
  });

  it("clears the echo area for a handled key", () => {
    const editor = createEditor();
    editor.globalMap.bind("C-x C-s", "save-buffer");
    editor.message("hello");
    editor.keys.pressFromKeyboard("C-x");
    expect(editor.echo).toBe("");
  });

  it("adds the armed sticky modifiers to the next key and clears them", async () => {
    const editor = createEditor();
    await withCounter(editor, "bump", "C-M-b");
    editor.keys.toggleSticky("control");
    editor.keys.toggleSticky("meta");
    expect(editor.keys.sticky).toEqual({ control: true, meta: true });
    expect(editor.keys.pressFromKeyboard("b")).toBe("handled");
    expect(editor.keys.sticky).toEqual({ control: false, meta: false });
    expect(await count(editor, "bump")).toBe(1);
  });

  it("toggles a sticky modifier off again", () => {
    const editor = createEditor();
    editor.keys.toggleSticky("control");
    editor.keys.toggleSticky("control");
    expect(editor.keys.sticky).toEqual({ control: false, meta: false });
  });

  it("gives the key to a waiting readKey first", async () => {
    const editor = createEditor();
    editor.globalMap.bind("C-x C-s", "save-buffer");
    editor.keys.toggleSticky("control");
    const reading = editor.keys.readKey();
    expect(editor.keys.pressFromKeyboard("C-x")).toBe("handled");
    await expect(reading).resolves.toBe("C-x");
    expect(editor.keys.pending).toEqual([]);
    expect(editor.keys.sticky.control).toBe(true);
  });

  it("finds ESC followed by a key as the meta key", async () => {
    const editor = createEditor();
    await withCounter(editor, "bump", "M-b");
    editor.keys.pressFromKeyboard("ESC");
    editor.keys.pressFromKeyboard("b");
    expect(await count(editor, "bump")).toBe(1);
  });
});

describe("pressFromButton", () => {
  it("runs a bound command", async () => {
    const { editor } = editorWithBuffers("a");
    await withCounter(editor, "bump", "C-c b");
    editor.keys.pressFromButton("C-c");
    editor.keys.pressFromButton("b");
    expect(await count(editor, "bump")).toBe(1);
  });

  it("gives an unbound key to the current buffer's kind, with the sticky modifiers", () => {
    const { editor, kind } = editorWithBuffers("a");
    editor.keys.toggleSticky("control");
    editor.keys.pressFromButton("TAB");
    expect(kind.received).toEqual([[editor.current, "C-TAB"]]);
  });

  it("does not give a key that ended a prefix to the buffer", () => {
    const { editor, kind } = editorWithBuffers("a");
    editor.globalMap.bind("C-x C-s", "save-buffer");
    editor.keys.pressFromButton("C-x");
    editor.keys.pressFromButton("q");
    expect(kind.received).toEqual([]);
    expect(editor.echo).toBe("C-x q is undefined");
  });

  it("drops an unbound key with no buffer open", () => {
    const editor = createEditor();
    expect(() => editor.keys.pressFromButton("a")).not.toThrow();
  });
});

describe("offerTypedText", () => {
  it("refuses text when nothing waits for a key", () => {
    const { editor, kind } = editorWithBuffers("a");
    expect(editor.keys.offerTypedText("a")).toBe(false);
    expect(kind.received).toEqual([]);
  });

  it("refuses text of more than one character", () => {
    const editor = createEditor();
    editor.keys.toggleSticky("control");
    expect(editor.keys.offerTypedText("ab")).toBe(false);
    expect(editor.keys.offerTypedText("")).toBe(false);
    expect(editor.keys.sticky.control).toBe(true);
  });

  it("takes a character after the sticky Ctrl as a key", async () => {
    const editor = createEditor();
    await withCounter(editor, "bump", "C-b");
    editor.keys.toggleSticky("control");
    expect(editor.keys.offerTypedText("b")).toBe(true);
    expect(await count(editor, "bump")).toBe(1);
  });

  it("takes a character that continues an open prefix", async () => {
    const editor = createEditor();
    await withCounter(editor, "bump", "C-x b");
    editor.keys.pressFromKeyboard("C-x");
    expect(editor.keys.offerTypedText("b")).toBe(true);
    expect(await count(editor, "bump")).toBe(1);
  });

  it("gives the character to a waiting readKey, space as SPC", async () => {
    const editor = createEditor();
    const reading = editor.keys.readKey();
    expect(editor.keys.offerTypedText(" ")).toBe(true);
    await expect(reading).resolves.toBe("SPC");
  });

  it("sends a sticky key no keymap binds to the buffer", () => {
    const { editor, kind } = editorWithBuffers("a");
    editor.keys.toggleSticky("meta");
    expect(editor.keys.offerTypedText("q")).toBe(true);
    expect(kind.received).toEqual([[editor.current, "M-q"]]);
  });
});

describe("cancel and keyboard-quit", () => {
  it("cancel clears the sequence and the sticky modifiers and rejects readKey with a quit", async () => {
    const editor = createEditor();
    editor.globalMap.bind("C-x C-s", "save-buffer");
    editor.keys.pressFromKeyboard("C-x");
    editor.keys.toggleSticky("meta");
    editor.keys.cancel();
    expect(editor.keys.pending).toEqual([]);
    expect(editor.keys.continuations).toEqual([]);
    expect(editor.keys.sticky).toEqual({ control: false, meta: false });
    const reading = editor.keys.readKey();
    editor.keys.cancel();
    await expect(reading).rejects.toThrow("Quit");
  });

  it("C-g after a prefix runs keyboard-quit, which says Quit", async () => {
    const editor = createEditor();
    editor.globalMap.bind("C-g", "keyboard-quit");
    editor.globalMap.bind("C-x C-g", "keyboard-quit");
    editor.keys.pressFromKeyboard("C-x");
    editor.keys.pressFromKeyboard("C-g");
    await settle();
    expect(editor.echo).toBe("Quit");
    expect(editor.keys.pending).toEqual([]);
  });

  it("keyboard-quit stops a running command", async () => {
    const editor = createEditor();
    editor.globalMap.bind("C-g", "keyboard-quit");
    await evaluate(
      editor,
      "(defvar ticks 0) (defcommand spin () (while t (setq ticks (1+ ticks))))",
    );
    const spinning = editor.runCommand("spin");
    await settle();
    expect(editor.busy).toBe(true);
    editor.keys.pressFromKeyboard("C-g");
    await spinning;
    await settle();
    expect(editor.busy).toBe(false);
    expect(editor.echo).toBe("Quit");
  });
});

import { describe, expect, it } from "vitest";
import type { Buffer, Editor } from "../kernel/contract";
import { createEditor } from "../kernel/start";
import { answer, evaluate, FakeKind, minibufferOpens } from "../kernel/test-support";
import { intern } from "../lisp/values";
import type { CardContent } from "./card-content.svelte";
import { messageRows } from "./help-rows";
import { listsFeature } from "./index";
import type { ListContent } from "./list-content.svelte";
import { runCardAction, runFact } from "./open-card";
import { runActionOnMarked } from "./open-list";

const branchCard = `(show-card "main"
  '(("Last commit" "2 days ago") ("Ahead" 3) ("Upstream" "origin/main"))
  :kind "Branch"
  :actions '(("Switch" switch-to-branch) ("Delete" delete-branch)))`;

async function installed(): Promise<Editor> {
  const editor = createEditor();
  editor.registerBufferKind(new FakeKind("text", editor));
  editor.defineMode({ name: "text-mode", label: "Text" });
  editor.modeNamed("text-mode")!.keymap.bind("C-c b", "show-buffers");
  await listsFeature().install(editor);
  return editor;
}

function open(editor: Editor, name: string, path?: string): Buffer {
  const buffer = editor.createBuffer({
    kind: "text",
    name,
    mode: "text-mode",
    content: null,
    path,
  });
  editor.show(buffer);
  return buffer;
}

function shownCard(editor: Editor): CardContent {
  expect(editor.current?.kind).toBe("card");
  return editor.current!.content as CardContent;
}

function shownFacts(editor: Editor): Record<string, string> {
  return Object.fromEntries(shownCard(editor).facts.map(({ name, value }) => [name, value]));
}

async function press(editor: Editor, label: string): Promise<void> {
  const card = shownCard(editor);
  await runCardAction(
    editor,
    card,
    card.actions.find((action) => action.label === label)!,
  );
}

async function follow(editor: Editor, name: string): Promise<void> {
  await runFact(
    editor,
    shownCard(editor).facts.find((fact) => fact.name === name)!,
  );
}

describe("show-card", () => {
  it("shows the facts and the kind, and calls each button with the card's name", async () => {
    const editor = await installed();
    await evaluate(
      editor,
      `(defvar called nil)
       (defun switch-to-branch (branch) (push (list "switch" branch) called))
       (defcommand delete-branch (branch) (push (list "delete" branch) called))`,
    );
    await evaluate(editor, branchCard);
    const card = shownCard(editor);
    expect(card.title).toBe("main");
    expect(card.kind).toBe("Branch");
    expect(card.facts).toEqual([
      { name: "Last commit", value: "2 days ago" },
      { name: "Ahead", value: "3" },
      { name: "Upstream", value: "origin/main" },
    ]);
    expect(card.actions.map(({ label }) => label)).toEqual(["Switch", "Delete"]);
    await press(editor, "Switch");
    await press(editor, "Delete");
    expect(await evaluate(editor, '(equal called \'(("delete" "main") ("switch" "main")))')).toBe(
      true,
    );
    expect(messageRows(editor).map(({ title, keys }) => [title, keys])).toEqual([
      ["Delete branch", "card"],
    ]);
  });

  it("calls a function for its facts again on refresh-card, and leaves out a nil value", async () => {
    const editor = await installed();
    await evaluate(editor, "(defvar ahead 3)");
    await evaluate(
      editor,
      `(show-card "main" (lambda () (list (list "Ahead" ahead) (list "Upstream" nil))))`,
    );
    expect(shownFacts(editor)).toEqual({ Ahead: "3" });
    await evaluate(editor, "(setq ahead 4)");
    await editor.runCommand("refresh-card");
    expect(shownFacts(editor)).toEqual({ Ahead: "4" });
  });

  it("reads dotted pairs too", async () => {
    const editor = await installed();
    await evaluate(
      editor,
      `(show-card "main" '(("Ahead" . 3) ("Upstream" . nil) ("Behind" . "2")))`,
    );
    expect(shownFacts(editor)).toEqual({ Ahead: "3", Behind: "2" });
  });

  it("stands in the folder it was opened from, also the second time", async () => {
    const editor = await installed();
    open(editor, "one", "/one/notes");
    await evaluate(editor, `(show-card "main" '(("Ahead" 3)))`);
    expect(editor.current!.directory).toBe("/one");
    open(editor, "two", "/two/notes");
    await evaluate(editor, `(show-card "main" '(("Ahead" 3)))`);
    expect(editor.current!.directory).toBe("/two");
  });

  it("keeps one buffer for a card named like an open file", async () => {
    const editor = await installed();
    const file = open(editor, "main");
    await evaluate(editor, `(show-card "main" '(("Ahead" 3)))`);
    await evaluate(editor, `(show-card "main" '(("Ahead" 4)))`);
    expect(shownFacts(editor)).toEqual({ Ahead: "4" });
    expect(editor.buffers).toHaveLength(2);
    expect(editor.buffers).toContain(file);
  });

  it.each([
    [`:colour "red"`, "show-card has no option :colour"],
    [`:actions '(("Delete" 3))`, "Wrong type argument: functionp, 3"],
    [`:kind 3`, "Wrong type argument: stringp, 3"],
  ])("opens no card with the option %s", async (option, says) => {
    const editor = await installed();
    await expect(evaluate(editor, `(show-card "main" nil ${option})`)).rejects.toThrow(says);
    expect(editor.buffers).toHaveLength(0);
  });
});

describe("the card of a function", () => {
  it("reads the keys of the text buffer it was called from, and runs there", async () => {
    const editor = await installed();
    const notes = open(editor, "notes");
    await editor.runCommand("describe-function", [intern("show-buffers")]);
    expect(shownCard(editor)).toMatchObject({ title: "Show buffers", kind: "Command" });
    expect(shownFacts(editor)).toEqual({
      Does: "List the open buffers; a tap shows one.",
      Asks: "Nothing",
      Keys: "C-c b, C-x C-b",
      Defined: "Built in",
    });
    await press(editor, "Run");
    expect(editor.current?.name).toBe("*Buffers*");
    expect(editor.buffers[1]).toBe(notes);
  });

  it("has no Run for what is no command, and is not opened for what is no function", async () => {
    const editor = await installed();
    await editor.runCommand("describe-function", [intern("show-card")]);
    expect(shownCard(editor)).toMatchObject({ title: "show-card", kind: "Function", actions: [] });
    await editor.runCommand("close-buffer");
    await editor.runCommand("describe-function", [intern("no-such-thing")]);
    expect(editor.echo).toBe("no-such-thing is not a function");
    expect(editor.buffers).toHaveLength(0);
  });
});

describe("the card of a buffer", () => {
  async function aboutFromBuffers(editor: Editor, name: string): Promise<void> {
    await editor.runCommand("show-buffers");
    const list = editor.current!.content as ListContent;
    list.mark(list.rows.find(({ title }) => title === name)!);
    const about = list.actions.find(({ label }) => label === "About")!;
    await runActionOnMarked(editor, list, about);
  }

  it("leads from Mode to the mode of the buffer, not of the list", async () => {
    const editor = await installed();
    open(editor, "notes", "/w/notes");
    await aboutFromBuffers(editor, "notes");
    expect(shownCard(editor)).toMatchObject({ title: "notes", kind: "Text buffer" });
    expect(shownFacts(editor)).toEqual({ File: "/w/notes", State: "no changes", Mode: "Text" });
    await follow(editor, "Mode");
    const mode = editor.current!.content as ListContent;
    expect(mode.title).toBe("Mode of notes");
    expect(mode.rows.map(({ title, keys }) => [title, keys])).toEqual([
      ["Text", undefined],
      ["Show buffers", "C-c b"],
    ]);
  });

  it("shows a state that changes while the card is open", async () => {
    const editor = await installed();
    const notes = open(editor, "notes");
    await editor.runCommand("describe-buffer", [notes]);
    expect(shownFacts(editor)).toEqual({ File: "No file", State: "open", Mode: "Text" });
    notes.modified = true;
    expect(shownCard(editor).facts[1]).toMatchObject({ value: "not saved", tone: "warn" });
  });

  it("follows its buffer to another name, file and mode", async () => {
    const editor = await installed();
    editor.defineMode({ name: "notes-mode", label: "Notes" });
    const notes = open(editor, "notes");
    await editor.runCommand("describe-buffer", [notes]);
    notes.name = "ideas";
    notes.path = "/w/ideas";
    notes.mode = "notes-mode";
    expect(shownCard(editor).title).toBe("ideas");
    expect(shownFacts(editor)).toEqual({ File: "/w/ideas", State: "no changes", Mode: "Notes" });
    expect(shownCard(editor).from?.keymaps[0]).toBe(editor.modeNamed("notes-mode")!.keymap);
  });

  it("leaves no row of itself in Buffers when it closes the card it is", async () => {
    const editor = await installed();
    open(editor, "notes");
    await editor.runCommand("describe-buffer", [editor.current!]);
    await aboutFromBuffers(editor, "*About*");
    await press(editor, "Close");
    const list = editor.current!.content as ListContent;
    expect(list.rows.map(({ title }) => title).sort()).toEqual(["*Buffers*", "notes"]);
  });

  it("closes the buffer and itself, and Buffers has no row of it left", async () => {
    const editor = await installed();
    const notes = open(editor, "notes");
    await aboutFromBuffers(editor, "notes");
    await press(editor, "Close");
    expect(editor.buffers.map(({ name }) => name)).toEqual(["*Buffers*"]);
    expect(editor.buffers).not.toContain(notes);
    const list = editor.current!.content as ListContent;
    expect(list.rows.map(({ title }) => title)).toEqual(["*Buffers*"]);
  });

  it("leaves the rows of a list of your own alone when it closes its buffer", async () => {
    const editor = await installed();
    const notes = open(editor, "notes");
    await evaluate(editor, "(defvar reads 0)");
    await evaluate(
      editor,
      `(show-list "Branches" (lambda () (setq reads (+ reads 1)) '((:title "main"))))`,
    );
    await editor.runCommand("describe-buffer", [notes]);
    await press(editor, "Close");
    expect(editor.current?.name).toBe("Branches");
    expect(await evaluate(editor, "reads")).toBe(1);
  });

  it("stays when the question before closing is answered with no", async () => {
    const editor = await installed();
    const notes = open(editor, "notes");
    notes.modified = true;
    await editor.runCommand("describe-buffer", [notes]);
    const closing = press(editor, "Close");
    await minibufferOpens(editor);
    await answer(editor, "no");
    await closing;
    expect(editor.buffers).toContain(notes);
    expect(shownCard(editor).title).toBe("notes");
  });

  it("says that its buffer is closed instead of acting on another", async () => {
    const editor = await installed();
    const notes = open(editor, "notes");
    await editor.runCommand("describe-buffer", [notes]);
    editor.kill(notes);
    for (const act of [
      () => press(editor, "Show"),
      () => press(editor, "Save"),
      () => press(editor, "Close"),
      () => follow(editor, "Mode"),
    ]) {
      editor.clearEcho();
      await act();
      expect(editor.echo).toBe("notes is closed");
      expect(shownFacts(editor).State).toBe("closed");
    }
  });
});

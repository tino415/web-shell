import { describe, expect, it, vi } from "vitest";
import type { Editor } from "../kernel/contract";
import { startEditor } from "../kernel/start";
import { FakeKind } from "../kernel/test-support";
import { intern } from "../lisp/values";
import type { CardContent } from "./card-content.svelte";
import { listsFeature } from "./index";
import type { ListContent } from "./list-content.svelte";
import { runCardAction } from "./open-card";
import { runRow } from "./open-list";

describe("a list opened from a list", () => {
  it.each([
    ["show-keys", "Keys of notes"],
    ["describe-mode", "Mode of notes"],
  ])("%s asked for twice keeps the buffer of the first", async (command, title) => {
    const editor = await editorOn("notes");
    await editor.runCommand(command);
    await editor.runCommand(command);
    expect(shownList(editor).title).toBe(title);
  });

  it.each([
    ["show-keys", "Close buffer"],
    ["show-commands", "Close buffer"],
  ])("a row of %s asked for twice acts on the buffer of the first", async (command, row) => {
    const editor = await editorOn("notes");
    const killed: (string | undefined)[] = [];
    editor.lisp.defineFunction({
      name: "close-buffer",
      doc: "",
      parameters: [],
      interactive: true,
      run: () => void killed.push(editor.current?.name),
    });
    await editor.runCommand(command);
    await editor.runCommand(command);
    await tap(editor, row);
    expect(killed).toEqual(["notes"]);
  });

  it.each([["*Commands* of the start screen", "show-commands", [], "Run row"]])(
    "the row Run of %s ends",
    async (_, command, args, row) => {
      const editor = await editorOn();
      await editor.runCommand(command, args);
      const runs = stopAfterTen(editor);
      await tap(editor, row);
      expect(runs()).toBeLessThan(3);
    },
  );

  it("the button Run of *Help* of the start screen ends", async () => {
    const editor = await editorOn();
    await editor.runCommand("describe-function", [intern("run-row")]);
    const runs = stopAfterTen(editor);
    const card = editor.current!.content as CardContent;
    expect(card.actions.map(({ label }) => label)).toEqual(["Run"]);
    await runCardAction(editor, card, card.actions[0]!);
    expect(runs()).toBeLessThan(3);
  });

  it("*Bindings* asked for twice lists no row Run", async () => {
    const editor = await editorOn("notes");
    await editor.runCommand("show-keys");
    await editor.runCommand("show-keys");
    expect(shownList(editor).rows.map(({ title }) => title)).not.toContain("Run");
  });
});

async function editorOn(...names: string[]): Promise<Editor> {
  const editor = await startEditor({}, [listsFeature()]);
  editor.registerBufferKind(new FakeKind("fake", editor));
  editor.defineMode({ name: "fundamental-mode" });
  for (const name of names) {
    editor.show(
      editor.createBuffer({ kind: "fake", name, mode: "fundamental-mode", content: null }),
    );
  }
  return editor;
}

function shownList(editor: Editor): ListContent {
  return editor.current?.content as ListContent;
}

async function tap(editor: Editor, title: string): Promise<void> {
  const list = shownList(editor);
  const index = list.rows.findIndex((row) => row.title === title);
  expect(index, `a row ${title}`).toBeGreaterThanOrEqual(0);
  list.setCursor(index);
  await runRow(editor, list.rowAtCursor);
}

function stopAfterTen(editor: Editor): () => number {
  let runs = 0;
  const runCommand = editor.runCommand.bind(editor);
  vi.spyOn(editor, "runCommand").mockImplementation(async (name, args) => {
    runs += 1;
    if (runs < 10) await runCommand(name, args);
  });
  return () => runs;
}

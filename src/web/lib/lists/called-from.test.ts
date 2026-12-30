import { describe, expect, it } from "vitest";
import type { Editor } from "../kernel/contract";
import { startEditor } from "../kernel/start";
import { FakeKind } from "../kernel/test-support";
import { listsFeature } from "./index";
import type { ListContent } from "./list-content.svelte";
import { runRow } from "./open-list";

describe("a list opened from a list", () => {
  it.each([
    ["describe-bindings", "Keys of notes"],
    ["describe-mode", "Mode of notes"],
  ])("%s asked for twice keeps the buffer of the first", async (command, title) => {
    const editor = await editorOn("notes");
    await editor.runCommand(command);
    await editor.runCommand(command);
    expect(shownList(editor).title).toBe(title);
  });

  it.each([
    ["describe-bindings", "Kill"],
    ["list-commands", "kill-buffer"],
  ])("a row of %s asked for twice acts on the buffer of the first", async (command, row) => {
    const editor = await editorOn("notes");
    const killed: (string | undefined)[] = [];
    editor.lisp.defineFunction({
      name: "kill-buffer",
      label: "Kill",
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

  it("*Bindings* asked for twice lists no row Run", async () => {
    const editor = await editorOn("notes");
    await editor.runCommand("describe-bindings");
    await editor.runCommand("describe-bindings");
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

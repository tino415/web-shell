import { describe, expect, it } from "vitest";
import { intern } from "../lisp";
import type { Editor } from "./contract";
import { createEditor } from "./start";
import { answer, minibufferOpens, settle } from "./test-support";

function editorWith(...commands: string[]): Editor {
  const editor = createEditor();
  for (const name of commands)
    editor.lisp.defineFunction({
      name,
      doc: "",
      parameters: [],
      interactive: true,
      run: () => null,
    });
  return editor;
}

async function listedFor(editor: Editor, typed: string): Promise<string[]> {
  editor.minibuffer.setInput(typed);
  await settle();
  return editor.minibuffer.active!.candidates.map(({ value }) => value);
}

describe("reading the name of a command", () => {
  it("a prompt for a command takes typed words for its name", async () => {
    const editor = editorWith("open-file", "open-folder", "save");
    const read = () => editor.readParameter({ name: "command", kind: "command" });

    const first = read();
    await minibufferOpens(editor);
    expect(await listedFor(editor, "open f ")).toEqual(["Open file", "Open folder"]);
    expect(await listedFor(editor, "open-f")).toEqual(["Open file", "Open folder"]);
    await answer(editor, "save ");
    expect(await first).toBe(intern("save"));

    const second = read();
    await answer(editor, "Open file");
    expect(await second).toBe(intern("open-file"));
  });
});

import { describe, expect, it } from "vitest";
import { createEditor } from "../kernel/start";
import { evaluate, settle } from "../kernel/test-support";
import { createFakeMachine } from "./fake-machine";
import { textFeature } from "./index";
import { createTextBuffer, textContentOf } from "./text-buffers";

describe("a text buffer marked as saved", () => {
  it("close-buffer asks about an edit made after the buffer was marked as saved", async () => {
    const editor = createEditor();
    await textFeature({ machine: createFakeMachine().machine }).install(editor);
    const buffer = await createTextBuffer(editor, { path: "/p/a.txt", text: "one" });
    editor.show(buffer);
    const text = textContentOf(buffer)!;
    text.insertAtPoint("first ");
    await evaluate(editor, "(set-buffer-modified-p nil)");
    text.insertAtPoint("second ");
    expect(buffer.modified).toBe(true);

    void editor.runCommand("close-buffer");
    await settle();
    expect(editor.minibuffer.active?.prompt).toBe("Buffer a.txt modified; kill anyway? (y or n) ");
    expect(editor.buffers).toEqual([buffer]);
  });
});

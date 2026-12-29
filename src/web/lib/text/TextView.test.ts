import { render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { describe, expect, it } from "vitest";
import { EditorBuffer } from "../kernel/buffer.svelte";
import { createFakeEditor } from "./fake-editor";
import { TextBuffer } from "./text-buffer.svelte";
import { createTextBuffer } from "./text-buffers";
import TextView from "./TextView.svelte";

describe("TextView", () => {
  it("attaches the buffer's text while shown and detaches on leaving", async () => {
    const fake = createFakeEditor();
    const buffer = await createTextBuffer(fake.editor, { name: "t", text: "hello" });
    const content = buffer.content as TextBuffer;
    const view = render(TextView, { editor: fake.editor, buffer });
    expect(content.editorView).toBeDefined();
    expect(view.getByTestId("text-view").textContent).toContain("hello");
    view.unmount();
    expect(content.editorView).toBeUndefined();
    expect(content.text()).toBe("hello");
  });

  it("clears the last message for a typed edit and not for one a command makes", async () => {
    const fake = createFakeEditor();
    const buffer = await createTextBuffer(fake.editor, { name: "t", text: "(" });
    const content = buffer.content as TextBuffer;
    const view = render(TextView, { editor: fake.editor, buffer });
    content.insertAtPoint(";");
    expect(fake.echoClears).toBe(0);
    content.editorView?.dispatch({ changes: { from: 1, insert: ")" }, userEvent: "input.type" });
    expect(fake.echoClears).toBe(1);
    content.editorView?.dispatch({ changes: { from: 0, to: 1 }, userEvent: "delete.backward" });
    expect(fake.echoClears).toBe(2);
    view.unmount();
  });

  it("keeps its view under a new name", () => {
    const { editor } = createFakeEditor();
    const content = new TextBuffer({ text: "hello" });
    const buffer = new EditorBuffer(1, "text", content, {
      name: "old.txt",
      view: "text",
      mode: "text-mode",
      directory: "/p",
    });
    const shown = render(TextView, { editor, buffer });
    const label = () => shown.getByTestId("text-input").getAttribute("aria-label");
    const view = content.editorView;
    expect(label()).toBe("old.txt");
    buffer.name = "new.txt";
    flushSync();
    expect(content.editorView).toBe(view);
    expect(label()).toBe("new.txt");
    shown.unmount();
  });

  it("makes the state read-only with the buffer", async () => {
    const fake = createFakeEditor();
    const buffer = await createTextBuffer(fake.editor, { name: "t", text: "x" });
    buffer.readOnly = true;
    const view = render(TextView, { editor: fake.editor, buffer });
    expect((buffer.content as TextBuffer).state.readOnly).toBe(true);
    view.unmount();
  });
});

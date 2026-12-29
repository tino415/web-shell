import { indentMore } from "@codemirror/commands";
import { afterEach, describe, expect, it } from "vitest";
import { TextBuffer } from "./text-buffer.svelte";

const states = ["detached", "attached"] as const;

describe.each(states)("TextBuffer %s", (state) => {
  const attached: { content: TextBuffer; host: HTMLElement }[] = [];

  function buffer(text: string, point = 0, savedText = text): TextBuffer {
    const content = new TextBuffer({ text, point, savedText });
    if (state === "attached") {
      const host = document.createElement("div");
      document.body.append(host);
      attached.push({ content, host });
      content.attach(host, []);
    }
    return content;
  }

  afterEach(() => {
    for (const { content, host } of attached.splice(0)) {
      content.detach();
      host.remove();
    }
  });

  it("keeps the CRLF line endings of a file for saving, and clamps the point to the document", () => {
    const text = buffer("ab\r\ncd\r\n", 8);
    expect(text.point).toBe(6);
    text.insertAtPoint("e");
    expect(text.fileText()).toBe("ab\r\ncd\r\ne");
  });

  it("saves with LF when a file mixes CRLF and bare LF", () => {
    expect(buffer("a\r\nb\nc").fileText()).toBe("a\nb\nc");
  });

  it("replaces text and grows its version with every change", () => {
    const text = buffer("hello world");
    text.replace(0, 5, "goodbye");
    expect(text.text()).toBe("goodbye world");
    expect(text.version).toBe(1);
    text.insertAtPoint("> ");
    expect(text.text()).toBe("> goodbye world");
    expect(text.version).toBe(2);
    expect(text.point).toBe(2);
  });

  it("undoes and redoes", () => {
    const text = buffer("abc");
    text.replace(3, 3, "d");
    text.undo();
    expect(text.text()).toBe("abc");
    text.redo();
    expect(text.text()).toBe("abcd");
  });

  it("is modified exactly while the text differs from the saved text", () => {
    const text = buffer("abc");
    const seen: boolean[] = [];
    text.watchModified((modified) => seen.push(modified));
    text.replace(3, 3, "d");
    expect(text.modified).toBe(true);
    text.replace(3, 4, "");
    expect(text.modified).toBe(false);
    text.replace(0, 0, "x");
    text.markSaved(text.text(), 7);
    expect(text.modified).toBe(false);
    expect(text.modifiedMs).toBe(7);
    expect(seen).toEqual([false, true, false, true, false]);
  });

  it("starts modified when the text is not the saved one", () => {
    expect(buffer("new", 0, "old").modified).toBe(true);
  });

  it("extends the region from the mark while it is active", () => {
    const text = buffer("one two three", 4);
    text.setMark();
    text.moveTo(7);
    expect(text.region).toEqual({ from: 4, to: 7 });
    expect(text.state.selection.main.anchor).toBe(4);
    expect(text.state.selection.main.head).toBe(7);
    text.deactivateMark();
    expect(text.state.selection.main.empty).toBe(true);
    text.moveTo(9);
    expect(text.state.selection.main.empty).toBe(true);
    expect(text.region).toEqual({ from: 4, to: 9 });
  });

  it("deactivates the mark on an edit and keeps it mapped", () => {
    const text = buffer("one two", 4);
    text.setMark();
    text.moveTo(7);
    text.replace(0, 0, "zero ");
    expect(text.markActive).toBe(false);
    expect(text.mark).toBe(9);
  });

  it("leaves nothing selected after an edit", () => {
    const text = buffer("one two three", 4);
    text.setMark();
    text.moveTo(7);
    text.runCommand(indentMore);
    expect(text.markActive).toBe(false);
    expect(text.state.selection.main.empty).toBe(true);
  });

  it("leaves nothing selected after an undo of a cut, and the redo still cuts", () => {
    const text = buffer("one two three", 4);
    text.setMark();
    text.moveTo(7);
    text.replace(4, 7, "");
    text.undo();
    expect(text.text()).toBe("one two three");
    expect(text.state.selection.main.empty).toBe(true);
    text.redo();
    expect(text.text()).toBe("one  three");
  });

  it("exchanges point and mark", () => {
    const text = buffer("abcdef", 1);
    expect(text.exchangePointAndMark()).toBe(false);
    text.setMark();
    text.moveTo(4);
    text.exchangePointAndMark();
    expect(text.point).toBe(1);
    expect(text.mark).toBe(4);
  });
});

describe("TextBuffer and the selection of its view", () => {
  function selectedInTheView(text: TextBuffer): TextBuffer {
    const view = text.attach(document.createElement("div"), []);
    view.dispatch({ selection: { anchor: 4, head: 7 }, userEvent: "select" });
    return text;
  }

  it("takes a selection the view made as the region", () => {
    const text = selectedInTheView(new TextBuffer({ text: "one two three" }));
    expect(text.region).toEqual({ from: 4, to: 7 });
    expect(text.markActive).toBe(true);
    text.detach();
  });

  it("takes a selection the view made as the region when an older mark is set", () => {
    const marked = new TextBuffer({ text: "one two three" });
    marked.setMark(0, false);
    const text = selectedInTheView(marked);
    expect(text.region).toEqual({ from: 4, to: 7 });
    expect(text.markActive).toBe(true);
    text.detach();
  });
});

describe("TextBuffer attach and detach", () => {
  it("keeps the text, the history and the point across attaching", () => {
    const text = new TextBuffer({ text: "abc" });
    text.replace(3, 3, "d");
    const host = document.createElement("div");
    const view = text.attach(host, []);
    expect(view.state.doc.toString()).toBe("abcd");
    view.dispatch({ changes: { from: 0, insert: "x" } });
    expect(text.version).toBe(2);
    expect(text.modified).toBe(true);
    text.detach();
    expect(text.editorView).toBeUndefined();
    expect(text.text()).toBe("xabcd");
    text.undo();
    text.undo();
    expect(text.text()).toBe("abc");
  });
});

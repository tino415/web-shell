import { indentMore } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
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

  it.each([
    ["a\r\nb\nc", "a\r\nb\nc!"],
    ["a\rb\nc", "a\rb\nc!"],
    ["a\r\nb\rc\r\n", "a\r\nb\rc\r\n!"],
  ])("keeps the ending of every line nobody edited in %j", (before, after) => {
    const text = buffer(before);
    text.replace(text.state.doc.length, text.state.doc.length, "!");
    expect(text.fileText()).toBe(after);
  });

  it.each([
    ["a\r\nb\r\n", "a\r\n\r\nb\r\n"],
    ["a\r\nb\n", "a\n\r\nb\n"],
  ])("ends a new line as every line of the file does, or with LF, in %j", (before, after) => {
    const text = buffer(before);
    text.replace(1, 1, "\n");
    expect(text.fileText()).toBe(after);
  });

  it("clamps the point when the new text is shorter", () => {
    const text = buffer("ab\r\ncd\r\nef\r\n", 9);
    text.replaceAll("a\r\nb\r\nc\r\n");
    expect(text.point).toBe(6);
    expect(text.fileText()).toBe("a\r\nb\r\nc\r\n");
  });

  it("keeps the point and the mark on their lines when other lines are replaced", () => {
    const text = new TextBuffer({ text: "one\ntwo\nthree\nfour" });
    text.setMark("one\n".length);
    text.moveTo("one\ntwo\nth".length);
    text.replaceAll("one is longer\ntwo\nthree\n4");
    expect(text.point).toBe("one is longer\ntwo\nth".length);
    expect(text.mark).toBe("one is longer\n".length);
  });

  it("keeps the point and the mark at the start of a line when lines are put in above it", () => {
    const text = new TextBuffer({ text: "one\ntwo\nthree" });
    text.setMark("one\n".length);
    text.moveTo("one\n".length);
    text.replaceAll("one\nnew\ntwo\nthree");
    expect(text.point).toBe("one\nnew\n".length);
    expect(text.mark).toBe("one\nnew\n".length);
  });

  it.each([
    ["one more two", "one two", 8, 4],
    ["one two", "one more two", 5, 10],
    ["😀x", "😁y", 2, 0],
  ])("keeps the point in the part of its line that stays: %s to %s", (before, after, from, to) => {
    const text = new TextBuffer({ text: `${before}\nnext` });
    text.moveTo(from);
    text.replaceAll(`${after}\nnext`);
    expect(text.point).toBe(to);
  });

  it("keeps the point at the end of its line when a region starts there", () => {
    const text = new TextBuffer({ text: "one\ntwo" });
    text.setMark("one\ntwo".length);
    text.moveTo("one".length);
    text.replaceAll("one\nnew\ntwo");
    expect(text.point).toBe("one".length);
    expect(text.mark).toBe("one\nnew\ntwo".length);
  });

  it("ends the region when an equal text replaces it", () => {
    const text = new TextBuffer({ text: "one\ntwo" });
    text.setMark(0);
    text.moveTo("one".length);
    text.replaceAll("one\ntwo");
    expect(text.markActive).toBe(false);
    expect(text.state.selection.main.empty).toBe(true);
  });

  it("takes a text of mixed line endings as it is", () => {
    const text = buffer("a\nb\nc");
    text.replaceAll("a\r\nb\nc");
    expect(text.fileText()).toBe("a\r\nb\nc");
  });

  it("takes the line endings of the text that replaces it", () => {
    const unix = buffer("a\nb\n");
    unix.replaceAll("a\r\nb\r\n");
    expect(unix.fileText()).toBe("a\r\nb\r\n");

    const mixed = buffer("a\r\nb\nc");
    mixed.replace(0, 1, "");
    mixed.replaceAll("a\r\nb\r\n");
    mixed.undo();
    expect(mixed.fileText()).toBe("a\r\nb\r\n");
  });

  it("undoes a replacement that keeps the kind of line endings", () => {
    const text = buffer("a\r\nb");
    text.replaceAll("c\r\nd");
    text.undo();
    expect(text.fileText()).toBe("a\r\nb");
  });

  it("is modified when only the line endings differ from the saved text", () => {
    const text = buffer("a\nb", 0, "a\r\nb");
    expect(text.modified).toBe(true);
    text.markSaved("a\nb", 1);
    expect(text.modified).toBe(false);
  });

  it("is not modified after a save of a text whose endings became alike", () => {
    const text = buffer("a\r\nb\n");
    text.replace(3, 5, "");
    expect(text.modified).toBe(true);
    text.markSaved(text.fileText(), 1);
    expect(text.modified).toBe(false);
    text.replace(0, 0, "x");
    expect(text.modified).toBe(true);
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

  it("shows the point again after it moved while the text was off screen", () => {
    const text = new TextBuffer({ text: "one\ntwo\nthree" });
    const host = document.createElement("div");
    document.body.append(host);
    const view = text.attach(host, []);
    view.scrollDOM.dispatchEvent(new Event("scroll"));
    text.detach();
    text.moveTo(8);
    const scrollTo = vi.spyOn(EditorView, "scrollIntoView");
    onTestFinished(() => {
      scrollTo.mockRestore();
      text.detach();
      host.remove();
    });
    text.attach(host, []);
    expect(scrollTo).toHaveBeenCalledWith(8, { y: "center" });
  });
});

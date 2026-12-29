import { describe, expect, it } from "vitest";
import * as editing from "./editing-commands";
import { createFakeEditor } from "./fake-editor";
import * as motion from "./motion-commands";
import { showPoint, splitAtPoint, textWithPoint } from "./test-text";
import type { TextBuffer } from "./text-buffer.svelte";
import { createTextBuffer, textContentOf } from "./text-buffers";

function after(marked: string, command: (text: TextBuffer) => unknown): string {
  const text = textWithPoint(marked);
  command(text);
  return showPoint(text);
}

async function afterTabIn(name: string, marked: string): Promise<string> {
  const { text, point } = splitAtPoint(marked);
  const { editor } = createFakeEditor();
  const buffer = await createTextBuffer(editor, { path: `/p/${name}`, text, point });
  const content = textContentOf(buffer)!;
  editing.indentForTabCommand(content);
  return showPoint(content);
}

describe("motion commands", () => {
  it.each([
    ["forward-char", "a|bc", motion.forwardChar, "ab|c"],
    ["forward-char across a line end", "a|\nb", motion.forwardChar, "a\n|b"],
    ["backward-char", "ab|c", motion.backwardChar, "a|bc"],
    ["forward-word", "|  foo bar", motion.forwardWord, "  foo| bar"],
    ["backward-word", "foo bar|  ", motion.backwardWord, "foo |bar  "],
    ["next-line", "ab|c\nde\nfgh", motion.nextLine, "abc\nde|\nfgh"],
    ["previous-line", "abc\nd|e", motion.previousLine, "a|bc\nde"],
    ["move-beginning-of-line", "x\nab|c", motion.moveBeginningOfLine, "x\n|abc"],
    ["move-end-of-line", "a|bc\nx", motion.moveEndOfLine, "abc|\nx"],
    ["beginning-of-buffer", "ab\nc|d", motion.beginningOfBuffer, "|ab\ncd"],
    ["end-of-buffer", "a|b\ncd", motion.endOfBuffer, "ab\ncd|"],
  ])("%s", (_name, marked, command, expected) => {
    expect(after(marked, command)).toBe(expected);
  });

  it("keeps the goal column across a short line", () => {
    const text = textWithPoint("abc|d\nx\nabcdef");
    motion.nextLine(text);
    motion.nextLine(text);
    expect(showPoint(text)).toBe("abcd\nx\nabc|def");
  });

  it("pages by twenty lines when no view is attached", () => {
    const lines = Array.from({ length: 30 }, (_, index) => `line ${index}`).join("\n");
    const text = textWithPoint("|" + lines);
    motion.scrollUpCommand(text);
    expect(text.state.doc.lineAt(text.point).number).toBe(21);
    motion.scrollDownCommand(text);
    expect(text.state.doc.lineAt(text.point).number).toBe(1);
  });

  it("goes to a line", () => {
    expect(after("|a\nb\nc", (text) => motion.gotoLine(text, 3))).toBe("a\nb\n|c");
    expect(after("|a\nb", (text) => motion.gotoLine(text, 99))).toBe("a\n|b");
  });
});

describe("editing commands", () => {
  it.each([
    ["delete-char", "a|bc", editing.deleteChar, "a|c"],
    ["open-line", "ab|c", editing.openLine, "ab|\nc"],
    ["transpose-chars", "ab|c", editing.transposeCharacters, "acb|"],
    ["newline", "ab|c", editing.newline, "ab\n|c"],
    ["indent-for-tab-command in plain text", "|a", editing.indentForTabCommand, "\t|a"],
    ["DEL", "ab|c", editing.deleteBackwardChar, "a|c"],
    ["<delete>", "ab|c", editing.deleteForwardChar, "ab|"],
  ])("%s", (_name, marked, command, expected) => {
    expect(after(marked, command)).toBe(expected);
  });

  const withoutIndentation = ["a.md", "a.sh", "a.toml", "a.ini", "a.diff", "Dockerfile"];
  it.each(withoutIndentation)("inserts a tab in %s", async (name) => {
    expect(await afterTabIn(name, "|a")).toBe("\t|a");
  });

  it("indents as the language does in a.ts", async () => {
    expect(await afterTabIn("a.ts", "{\n|a\n}")).toBe("{\n  |a\n}");
  });

  it("indents the lines of a region in a.ts when its last line is in a comment", async () => {
    const { text, point } = splitAtPoint("{\n      a;\n/*\n|x */\n}");
    const { editor } = createFakeEditor();
    const buffer = await createTextBuffer(editor, { path: "/p/a.ts", text, point });
    const content = textContentOf(buffer)!;
    content.setMark(2);
    editing.indentForTabCommand(content);
    expect(content.text()).toBe("{\n  a;\n  /*\nx */\n}");
  });

  it("inserts no tab in a line the parser of the language has not reached", async () => {
    const far = "f(1);\n".repeat(200_000);
    const { editor } = createFakeEditor();
    const buffer = await createTextBuffer(editor, {
      path: "/p/a.ts",
      text: far,
      point: far.length,
    });
    const content = textContentOf(buffer)!;
    editing.indentForTabCommand(content);
    expect(content.text() === far).toBe(true);
  });

  it.each([
    ["on an empty line", "a\r\n|\r\nb\n", "a\r\n\n\r\nb\n"],
    ["on an empty line, after its carriage return", "a\r\n\r|\nb\n", "a\r\n\r\n\nb\n"],
    ["before the carriage return of a line", "a|\r\nb\n", "a\n\r\nb\n"],
  ])("keeps the carriage returns of a mixed file for a new line %s", (_, marked, expected) => {
    const text = textWithPoint(marked);
    editing.newline(text);
    expect(text.fileText()).toBe(expected);
  });

  it("refuses delete-char at the end of the buffer", () => {
    expect(() => after("ab|", editing.deleteChar)).toThrow("End of buffer");
  });

  it("sets the mark and says so", () => {
    const text = textWithPoint("ab|c");
    expect(editing.setMarkCommand(text)).toBe("Mark set");
    expect(text.mark).toBe(2);
    expect(text.markActive).toBe(true);
  });

  it("marks the whole buffer", () => {
    const text = textWithPoint("ab|c");
    editing.markWholeBuffer(text);
    expect(text.point).toBe(0);
    expect(text.region).toEqual({ from: 0, to: 3 });
  });

  it("exchanges point and mark, or says there is none", () => {
    const text = textWithPoint("a|bc");
    expect(() => editing.exchangePointAndMark(text)).toThrow("No mark set in this buffer");
    text.setMark();
    motion.endOfBuffer(text);
    editing.exchangePointAndMark(text);
    expect(text.point).toBe(1);
    expect(text.mark).toBe(3);
  });

  it("deletes the active region with DEL", () => {
    const text = textWithPoint("a|bcd");
    text.setMark();
    motion.forwardChar(text);
    motion.forwardChar(text);
    editing.deleteBackwardChar(text);
    expect(showPoint(text)).toBe("a|d");
  });

  it("undoes and redoes, saying when nothing is left", () => {
    const text = textWithPoint("ab|");
    expect(() => editing.undoChange(text)).toThrow("No further undo information");
    editing.insertText(text, "c");
    editing.undoChange(text);
    expect(text.text()).toBe("ab");
    editing.redoChange(text);
    expect(text.text()).toBe("abc");
    expect(() => editing.redoChange(text)).toThrow("No further redo information");
  });

  it("refuses comment-dwim without comment syntax", () => {
    expect(() => after("|a", editing.commentDwim)).toThrow("No comment syntax is defined");
  });
});

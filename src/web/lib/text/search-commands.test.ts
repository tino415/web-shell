import { describe, expect, it } from "vitest";
import { createFakeEditor } from "./fake-editor";
import { highlightedQuery } from "./search";
import { isearch, replaceFromPoint, replaceString, searchFor } from "./search-commands";
import { showPoint, textWithPoint } from "./test-text";

describe("search", () => {
  it("moves after the next match and highlights the matches", () => {
    const { editor } = createFakeEditor();
    const text = textWithPoint("|foo bar foo");
    const memory = { last: undefined };
    searchFor(editor, text, memory, "foo", "forward");
    expect(showPoint(text)).toBe("foo| bar foo");
    expect(text.state.field(highlightedQuery)).toBe("foo");
    searchFor(editor, text, memory, "", "forward");
    expect(showPoint(text)).toBe("foo bar foo|");
  });

  it("wraps with a message", () => {
    const fake = createFakeEditor();
    const text = textWithPoint("foo b|ar");
    searchFor(fake.editor, text, { last: undefined }, "foo", "forward");
    expect(showPoint(text)).toBe("foo| bar");
    expect(fake.messages).toEqual(["Search wrapped: foo"]);
  });

  it("searches backward to the start of the match", () => {
    const { editor } = createFakeEditor();
    const text = textWithPoint("foo foo|");
    searchFor(editor, text, { last: undefined }, "foo", "backward");
    expect(showPoint(text)).toBe("foo |foo");
  });

  it("folds case for a lower-case query only", () => {
    const { editor } = createFakeEditor();
    const text = textWithPoint("|Foo");
    searchFor(editor, text, { last: undefined }, "foo", "forward");
    expect(text.point).toBe(3);
    expect(() => searchFor(editor, text, { last: undefined }, "FOO", "forward")).toThrow(
      "Search failed: FOO",
    );
  });

  it("refuses an empty search with no previous one", () => {
    const { editor } = createFakeEditor();
    expect(() =>
      searchFor(editor, textWithPoint("|a"), { last: undefined }, "", "forward"),
    ).toThrow("No previous search");
  });

  it("reads the text in the minibuffer and offers the last search", async () => {
    const fake = createFakeEditor();
    const memory = { last: "bar" as string | undefined };
    fake.answers.push("");
    const text = textWithPoint("|foo bar");
    await isearch(fake.editor, text, memory, "forward");
    expect(fake.prompts).toEqual(["Search (default bar): "]);
    expect(showPoint(text)).toBe("foo bar|");
  });

  it("replaces from the point on and says how many", async () => {
    const text = textWithPoint("a a |a a");
    expect(replaceFromPoint(text, "a", "b")).toBe("Replaced 2 occurrences");
    expect(text.text()).toBe("a a b b");
    const fake = createFakeEditor();
    fake.parameterAnswers.push("b", "c");
    const other = textWithPoint("|b");
    expect(await replaceString(fake.editor, other)).toBe("Replaced 1 occurrence");
    expect(other.text()).toBe("c");
    expect(fake.prompts).toEqual(["Replace: ", "With: "]);
  });

  it("deletes the matches when With is left empty", async () => {
    const fake = createFakeEditor();
    fake.parameterAnswers.push("a", null);
    const text = textWithPoint("|banana");
    expect(await replaceString(fake.editor, text)).toBe("Replaced 3 occurrences");
    expect(text.text()).toBe("bnn");
  });
});

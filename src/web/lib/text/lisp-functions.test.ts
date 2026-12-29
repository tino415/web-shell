import { describe, expect, it } from "vitest";
import { createFakeEditor } from "./fake-editor";
import { defineBufferFunctions } from "./lisp-functions";
import { showPoint } from "./test-text";
import type { TextBuffer } from "./text-buffer.svelte";
import { createTextBuffer } from "./text-buffers";

async function setup(text: string, point: number) {
  const fake = createFakeEditor();
  defineBufferFunctions(fake.editor);
  const buffer = await createTextBuffer(fake.editor, { name: "t", text, point });
  return { fake, content: buffer.content as TextBuffer };
}

describe("buffer functions for Lisp", () => {
  it("reports positions counted from 1", async () => {
    const { fake } = await setup("ab\ncd", 4);
    expect(await fake.run("point")).toBe(5);
    expect(await fake.run("point-min")).toBe(1);
    expect(await fake.run("point-max")).toBe(6);
    expect(await fake.run("line-number-at-pos")).toBe(2);
    expect(await fake.run("line-number-at-pos", 1)).toBe(1);
    expect(await fake.run("current-column")).toBe(1);
  });

  it("moves, inserts, reads and deletes", async () => {
    const { fake, content } = await setup("hello world", 0);
    expect(await fake.run("goto-char", 6)).toBe(6);
    await fake.run("insert", ",", " big");
    expect(showPoint(content)).toBe("hello, big| world");
    expect(await fake.run("buffer-substring", 1, 6)).toBe("hello");
    await fake.run("delete-region", 6, 11);
    expect(await fake.run("buffer-string")).toBe("hello world");
  });

  it("reports the mark and the region", async () => {
    const { fake, content } = await setup("abcdef", 4);
    expect(await fake.run("mark")).toBeNull();
    await expect(fake.run("region-beginning")).rejects.toThrow("no region");
    content.setMark(1);
    expect(await fake.run("mark")).toBe(2);
    expect(await fake.run("region-beginning")).toBe(2);
    expect(await fake.run("region-end")).toBe(5);
  });

  it("searches forward to after the match, or answers nil", async () => {
    const { fake } = await setup("one two one", 1);
    expect(await fake.run("search-forward", "one")).toBe(12);
    expect(await fake.run("search-forward", "one")).toBeNull();
  });

  it("raises a user-error outside a text buffer", async () => {
    const fake = createFakeEditor();
    defineBufferFunctions(fake.editor);
    await expect(fake.run("point")).rejects.toMatchObject({ condition: "user-error" });
  });
});

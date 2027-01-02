import { describe, expect, it } from "vitest";
import type { Buffer, Editor } from "../kernel/contract";
import { createEditor } from "../kernel/start";
import { FakeKind } from "../kernel/test-support";
import type { CardFact } from "./card-content.svelte";
import { listsFeature } from "./index";
import { cardContentOf, openCard } from "./open-card";

async function installed(): Promise<Editor> {
  const editor = createEditor();
  editor.registerBufferKind(new FakeKind("text", editor));
  await listsFeature().install(editor);
  return editor;
}

function standIn(editor: Editor, folder: string): Buffer {
  const buffer = editor.createBuffer({
    kind: "text",
    name: folder,
    mode: "text-mode",
    content: null,
    directory: folder,
  });
  editor.show(buffer);
  return buffer;
}

interface SlowOpening {
  isOver: Promise<void>;
  answer(ahead: string): void;
  fail(): void;
}

function openSlowly(editor: Editor): SlowOpening {
  let answer: (facts: CardFact[]) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const facts = new Promise<CardFact[]>((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return {
    isOver: openCard(editor, "main", { title: "main", facts: () => facts }),
    answer: (ahead) => answer([{ name: "Ahead", value: ahead }]),
    fail: () => fail(new Error("No such branch")),
  };
}

function cardsNamedMain(editor: Editor): Buffer[] {
  return editor.buffers.filter(({ name, kind }) => name === "main" && kind === "card");
}

describe("openCard with facts that take long", () => {
  it.each(["older first", "newer first"])(
    "shows the newer facts in the newer folder, %s",
    async (order) => {
      const editor = await installed();
      standIn(editor, "/older");
      const older = openSlowly(editor);
      standIn(editor, "/newer");
      const newer = openSlowly(editor);
      const [first, second] = order === "older first" ? [older, newer] : [newer, older];
      first.answer(first === older ? "1" : "2");
      await first.isOver;
      second.answer(second === older ? "1" : "2");
      await second.isOver;
      expect(editor.current?.directory).toBe("/newer");
      expect(cardContentOf(editor.current)?.facts).toEqual([{ name: "Ahead", value: "2" }]);
    },
  );

  it("does not bring back a card closed meanwhile", async () => {
    const editor = await installed();
    standIn(editor, "/older");
    const closed = openSlowly(editor);
    editor.kill(cardsNamedMain(editor)[0]!);
    const reopened = openSlowly(editor);
    reopened.answer("2");
    await reopened.isOver;
    closed.answer("1");
    await closed.isOver;
    expect(cardsNamedMain(editor)).toEqual([editor.current]);
    expect(cardContentOf(editor.current)?.facts).toEqual([{ name: "Ahead", value: "2" }]);
  });

  it("keeps the empty card for the newer facts when the older ones fail", async () => {
    const editor = await installed();
    const older = openSlowly(editor);
    const newer = openSlowly(editor);
    older.fail();
    await expect(older.isOver).rejects.toThrow("No such branch");
    newer.answer("2");
    await newer.isOver;
    expect(cardContentOf(editor.current)?.facts).toEqual([{ name: "Ahead", value: "2" }]);
  });

  it("leaves no empty card behind when its only facts fail", async () => {
    const editor = await installed();
    const opening = openSlowly(editor);
    opening.fail();
    await expect(opening.isOver).rejects.toThrow("No such branch");
    expect(editor.buffers).toHaveLength(0);
  });
});

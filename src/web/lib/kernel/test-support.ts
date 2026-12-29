import { expect, vi } from "vitest";
import type { Buffer, BufferKind, Editor, SavedSession, SessionStore } from "./contract";
import { createEditor } from "./start";
import type { KeyStroke } from "./keys";

export async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

export async function minibufferOpens(editor: Editor): Promise<void> {
  await vi.waitFor(() => expect(editor.minibuffer.active).toBeDefined());
}

export async function answer(editor: Editor, text: string): Promise<void> {
  await minibufferOpens(editor);
  editor.minibuffer.setInput(text);
  editor.minibuffer.accept();
}

export class FakeKind implements BufferKind {
  readonly received: [Buffer, KeyStroke][] = [];
  readonly killedBuffers: Buffer[] = [];

  constructor(
    readonly kind: string,
    private readonly editor: Editor,
  ) {}

  receiveKey(buffer: Buffer, stroke: KeyStroke): boolean {
    this.received.push([buffer, stroke]);
    return true;
  }

  killed(buffer: Buffer): void {
    this.killedBuffers.push(buffer);
  }

  saved(buffer: Buffer): unknown {
    return buffer.name.startsWith("unsaved") ? undefined : { name: buffer.name };
  }

  async restore(saved: unknown): Promise<Buffer | undefined> {
    const { name } = saved as { name: string };
    if (name === "broken") throw new Error("cannot restore broken");
    return this.editor.createBuffer({
      kind: this.kind,
      name,
      mode: "fundamental-mode",
      content: null,
    });
  }
}

export class MemorySession implements SessionStore {
  saves = 0;

  constructor(public session: SavedSession | undefined = undefined) {}

  load(): SavedSession | undefined {
    return this.session;
  }

  save(session: SavedSession): void {
    this.saves += 1;
    this.session = structuredClone(session);
  }
}

export function editorWithBuffers(...names: string[]): { editor: Editor; kind: FakeKind } {
  const editor = createEditor();
  const kind = new FakeKind("fake", editor);
  editor.registerBufferKind(kind);
  editor.defineMode({ name: "fundamental-mode" });
  for (const name of names.reverse()) {
    editor.show(
      editor.createBuffer({ kind: "fake", name, mode: "fundamental-mode", content: null }),
    );
  }
  return { editor, kind };
}

export async function evaluate(editor: Editor, source: string): Promise<unknown> {
  return editor.lisp.evaluateSource(source, "test.lisp");
}

import type { Buffer, Editor } from "../kernel/contract";
import { ListContent, type ListAction, type ListRow, type ListSpec } from "./list-content.svelte";

export const listKind = "list";
export const listMode = "list-mode";

export async function openList(editor: Editor, name: string, spec: ListSpec): Promise<void> {
  const buffer = reusableBuffer(editor, name) ?? createListBuffer(editor, name);
  const content = buffer.content as ListContent;
  try {
    await content.replace(spec);
  } catch (error) {
    if (!content.isFilled) editor.kill(buffer);
    throw error;
  }
  editor.show(buffer);
}

export function listContentOf(buffer: Buffer | undefined): ListContent | undefined {
  return buffer?.kind === listKind && buffer.content instanceof ListContent
    ? buffer.content
    : undefined;
}

export async function runRow(editor: Editor, row: ListRow | undefined): Promise<void> {
  if (row?.run !== undefined) await runUnlessRunning(editor, row, row.run);
}

export async function runActionOnMarked(
  editor: Editor,
  list: ListContent,
  action: ListAction,
): Promise<void> {
  await runUnlessRunning(editor, action, () => list.runOnMarked(action));
}

const running = new WeakSet<ListRow | ListAction>();

async function runUnlessRunning(
  editor: Editor,
  tapped: ListRow | ListAction,
  run: () => unknown,
): Promise<void> {
  if (running.has(tapped)) return;
  running.add(tapped);
  try {
    await run();
  } catch (error) {
    editor.report(error);
  } finally {
    running.delete(tapped);
  }
}

function reusableBuffer(editor: Editor, name: string): Buffer | undefined {
  const existing = editor.bufferNamed(name);
  return listContentOf(existing) === undefined ? undefined : existing;
}

function createListBuffer(editor: Editor, name: string): Buffer {
  return editor.createBuffer({
    kind: listKind,
    name,
    mode: listMode,
    content: new ListContent(),
    view: listKind,
    readOnly: true,
  });
}

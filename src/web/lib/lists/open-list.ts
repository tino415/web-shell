import type { Buffer, Editor } from "../kernel/contract";
import { ListContent, type ListRow, type ListSpec } from "./list-content.svelte";

export const listKind = "list";
export const listMode = "list-mode";

export async function openList(editor: Editor, name: string, spec: ListSpec): Promise<void> {
  const buffer = reusableBuffer(editor, name) ?? createListBuffer(editor, name);
  await (buffer.content as ListContent).replace(spec);
  editor.show(buffer);
}

export function listContentOf(buffer: Buffer | undefined): ListContent | undefined {
  return buffer?.kind === listKind && buffer.content instanceof ListContent
    ? buffer.content
    : undefined;
}

export async function runRow(editor: Editor, row: ListRow | undefined): Promise<void> {
  if (row?.run === undefined) return;
  try {
    await row.run();
  } catch (error) {
    editor.report(error);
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

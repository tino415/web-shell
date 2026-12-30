import type { Buffer, Editor } from "../kernel/contract";
import type { Keymap } from "../kernel/keymap";
import { listContentOf } from "./open-list";

export interface CalledFrom {
  buffer: Buffer | undefined;
  keymaps: readonly Keymap[];
}

export function calledFrom(editor: Editor): CalledFrom {
  return openerOfShownList(editor) ?? { buffer: editor.current, keymaps: editor.activeKeymaps() };
}

function openerOfShownList(editor: Editor): CalledFrom | undefined {
  const opener = listContentOf(editor.current)?.from;
  const isClosed = opener?.buffer !== undefined && !editor.buffers.includes(opener.buffer);
  return isClosed ? undefined : opener;
}

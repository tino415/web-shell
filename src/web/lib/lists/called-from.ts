import type { Buffer, Editor } from "../kernel/contract";
import type { Keymap } from "../kernel/keymap";
import { cardContentOf } from "./open-card";
import { listContentOf } from "./open-list";

export interface CalledFrom {
  buffer: Buffer | undefined;
  keymaps: readonly Keymap[];
}

export function calledFrom(editor: Editor): CalledFrom {
  return openerOfWhatIsShown(editor) ?? { buffer: editor.current, keymaps: editor.activeKeymaps() };
}

export function calledWhereItIs(editor: Editor, buffer: Buffer): CalledFrom {
  const mode = editor.modeNamed(buffer.mode);
  if (mode === undefined) return { buffer, keymaps: [editor.globalMap] };
  return { buffer, keymaps: mode.isolated ? [mode.keymap] : [mode.keymap, editor.globalMap] };
}

function openerOfWhatIsShown(editor: Editor): CalledFrom | undefined {
  const opener = (listContentOf(editor.current) ?? cardContentOf(editor.current))?.from;
  const isClosed = opener?.buffer !== undefined && !editor.buffers.includes(opener.buffer);
  return isClosed ? undefined : opener;
}

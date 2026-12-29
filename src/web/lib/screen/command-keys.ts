import type { Editor } from "../kernel/contract";
import { whereIs } from "../kernel/keymap";
import { formatKeySequence } from "../kernel/keys";

export function keysOfCommand(editor: Editor, command: string): string {
  const [shortest] = whereIs(editor.activeKeymaps(), command);
  return shortest === undefined ? "" : formatKeySequence(shortest);
}

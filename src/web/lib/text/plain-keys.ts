import type { KeyStroke } from "../kernel/keys";
import * as editing from "./editing-commands";
import * as motion from "./motion-commands";
import type { TextBuffer } from "./text-buffer.svelte";

export interface PlainKey {
  stroke: KeyStroke;
  codeMirrorKey: string;
  edits: boolean;
  run: (text: TextBuffer) => void;
}

export const plainKeys: readonly PlainKey[] = [
  { stroke: "RET", codeMirrorKey: "Enter", edits: true, run: editing.newline },
  { stroke: "TAB", codeMirrorKey: "Tab", edits: true, run: editing.indentForTabCommand },
  { stroke: "DEL", codeMirrorKey: "Backspace", edits: true, run: editing.deleteBackwardChar },
  { stroke: "<delete>", codeMirrorKey: "Delete", edits: true, run: editing.deleteForwardChar },
  { stroke: "<left>", codeMirrorKey: "ArrowLeft", edits: false, run: motion.backwardChar },
  { stroke: "<right>", codeMirrorKey: "ArrowRight", edits: false, run: motion.forwardChar },
  { stroke: "<up>", codeMirrorKey: "ArrowUp", edits: false, run: motion.previousLine },
  { stroke: "<down>", codeMirrorKey: "ArrowDown", edits: false, run: motion.nextLine },
  { stroke: "<home>", codeMirrorKey: "Home", edits: false, run: motion.moveBeginningOfLine },
  { stroke: "<end>", codeMirrorKey: "End", edits: false, run: motion.moveEndOfLine },
  { stroke: "<prior>", codeMirrorKey: "PageUp", edits: false, run: motion.scrollDownCommand },
  { stroke: "<next>", codeMirrorKey: "PageDown", edits: false, run: motion.scrollUpCommand },
];

export function plainKeyOf(stroke: KeyStroke): PlainKey | undefined {
  return plainKeys.find((key) => key.stroke === stroke);
}

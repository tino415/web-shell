import type { Editor, EditorOptions, Feature } from "./contract";
import defaultsSource from "./defaults.lisp?raw";
import { KernelEditor } from "./editor.svelte";
import { formerNames } from "./former-names";
import { defineKernelNatives } from "./natives";

export function createEditor(options?: EditorOptions): Editor {
  const editor = new KernelEditor(options);
  for (const [former, current] of Object.entries(formerNames))
    editor.lisp.acceptFormerName(former, current);
  defineKernelNatives(editor);
  bindMinibufferKeys(editor);
  return editor;
}

export async function startEditor(
  options: EditorOptions,
  features: readonly Feature[],
): Promise<Editor> {
  const editor = createEditor(options);
  await editor.load(defaultsSource, "defaults.lisp");
  for (const feature of features) {
    try {
      await feature.install(editor);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      editor.report(new Error(`The feature ${feature.name} did not install: ${text}`));
    }
  }
  return editor;
}

function bindMinibufferKeys(editor: Editor): void {
  const keymap = editor.keymapNamed("minibuffer-map")!;
  keymap.bind("RET", "accept-answer");
  keymap.bind("TAB", "complete-answer");
  keymap.bind("S-TAB", "previous-question");
  keymap.bind("<up>", "select-next-answer");
  keymap.bind("C-n", "select-next-answer");
  keymap.bind("<down>", "select-previous-answer");
  keymap.bind("C-p", "select-previous-answer");
  keymap.bind("C-g", "quit");
  keymap.bind("ESC ESC ESC", "quit");
}

import type { Editor, EditorOptions, Feature } from "./contract";
import defaultsSource from "./defaults.lisp?raw";
import { KernelEditor } from "./editor.svelte";
import { defineKernelNatives } from "./natives";

export function createEditor(options?: EditorOptions): Editor {
  const editor = new KernelEditor(options);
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
  keymap.bind("RET", "minibuffer-accept");
  keymap.bind("TAB", "minibuffer-complete");
  keymap.bind("<down>", "minibuffer-next");
  keymap.bind("C-n", "minibuffer-next");
  keymap.bind("<up>", "minibuffer-previous");
  keymap.bind("C-p", "minibuffer-previous");
  keymap.bind("C-g", "keyboard-quit");
  keymap.bind("ESC ESC ESC", "keyboard-quit");
}

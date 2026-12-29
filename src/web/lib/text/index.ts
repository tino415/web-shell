import type { Editor, Feature } from "../kernel/contract";
import type { MachineClient } from "../machine/client";
import { defineCommands } from "./commands";
import { languages, progMode } from "./languages";
import { defineBufferFunctions } from "./lisp-functions";
import type { SearchMemory } from "./search-commands";
import textSource from "./text.lisp?raw";
import { textBufferKind } from "./text-kind";
import TextView from "./TextView.svelte";

export { TextBuffer } from "./text-buffer.svelte";

export function textFeature(parts: { machine: MachineClient }): Feature {
  return {
    name: "text",
    views: { text: TextView },
    async install(editor) {
      const search: SearchMemory = { last: undefined };
      editor.registerBufferKind(textBufferKind(editor, parts.machine));
      defineCommands({ editor, machine: parts.machine, search });
      defineBufferFunctions(editor);
      await editor.load(textSource, "text.lisp");
      defineLanguageModes(editor);
    },
  };
}

function defineLanguageModes(editor: Editor): void {
  for (const language of languages) {
    if (editor.modeNamed(language.mode)) continue;
    editor.defineMode({ name: language.mode, label: language.label, parent: progMode });
  }
}

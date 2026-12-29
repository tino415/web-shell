import type { Editor, Feature } from "../kernel/contract";
import { defineListCommands } from "./list-commands";
import ListView from "./ListView.svelte";
import listsSource from "./lists.lisp?raw";
import { listKind } from "./open-list";

export function listsFeature(): Feature {
  return {
    name: "lists",
    views: { [listKind]: ListView },
    install: (editor) => installLists(editor),
  };
}

async function installLists(editor: Editor): Promise<void> {
  editor.registerBufferKind({ kind: listKind, saved: () => undefined });
  defineListCommands(editor);
  await editor.load(listsSource, "lists.lisp");
}

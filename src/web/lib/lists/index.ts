import type { Editor, Feature } from "../kernel/contract";
import { defineCardCommands } from "./card-commands";
import CardView from "./CardView.svelte";
import { defineListCommands } from "./list-commands";
import ListView from "./ListView.svelte";
import listsSource from "./lists.lisp?raw";
import { cardKind } from "./open-card";
import { listKind } from "./open-list";

export function listsFeature(): Feature {
  return {
    name: "lists",
    views: { [listKind]: ListView, [cardKind]: CardView },
    install: (editor) => installLists(editor),
  };
}

async function installLists(editor: Editor): Promise<void> {
  for (const kind of [listKind, cardKind])
    editor.registerBufferKind({ kind, saved: () => undefined });
  defineListCommands(editor);
  defineCardCommands(editor);
  await editor.load(listsSource, "lists.lisp");
}

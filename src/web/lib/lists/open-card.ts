import type { Buffer, Editor } from "../kernel/contract";
import { CardContent, type CardAction, type CardFact, type CardSpec } from "./card-content.svelte";
import { runUnlessRunning } from "./open-list";

export const cardKind = "card";
export const cardMode = "card-mode";

export async function openCard(editor: Editor, name: string, spec: CardSpec): Promise<void> {
  const directory = editor.current?.directory;
  const buffer = cardOpenedAs(editor, name) ?? createCardBuffer(editor, name);
  const content = buffer.content as CardContent;
  try {
    if ((await content.replaceUnlessOvertaken(spec)) === "overtaken") return;
  } catch (error) {
    if (content.hasNothingToShow) editor.kill(buffer);
    throw error;
  }
  if (!editor.buffers.includes(buffer)) return;
  buffer.directory = directory ?? buffer.directory;
  editor.show(buffer);
}

export function cardContentOf(buffer: Buffer | undefined): CardContent | undefined {
  return buffer?.kind === cardKind && buffer.content instanceof CardContent
    ? buffer.content
    : undefined;
}

export async function runFact(editor: Editor, fact: CardFact): Promise<void> {
  if (fact.run !== undefined) await runUnlessRunning(editor, fact, fact.run);
}

export async function runCardAction(
  editor: Editor,
  card: CardContent,
  action: CardAction,
): Promise<void> {
  await runUnlessRunning(editor, action, () => card.runAction(action));
}

function cardOpenedAs(editor: Editor, name: string): Buffer | undefined {
  return editor.buffers.find((buffer) => cardContentOf(buffer)?.openedAs === name);
}

function createCardBuffer(editor: Editor, name: string): Buffer {
  return editor.createBuffer({
    kind: cardKind,
    name,
    mode: cardMode,
    content: new CardContent(name),
    view: cardKind,
    readOnly: true,
  });
}

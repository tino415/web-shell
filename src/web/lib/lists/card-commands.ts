import type { Buffer, Editor } from "../kernel/contract";
import { existingBuffer, keywordOptions, rest } from "../kernel/natives/arguments";
import type { Tone } from "./list-content.svelte";
import { calledWhereItIs } from "./called-from";
import type { CardFact, CardSpec } from "./card-content.svelte";
import { isOpenOrSaysSo, modeLabel, showIfOpen } from "./help-rows";
import { cardOfLisp } from "./lisp-rows";
import { bufferListName, defineCommand } from "./list-commands";
import { cardContentOf, openCard } from "./open-card";
import { listContentOf } from "./open-list";

export function defineCardCommands(editor: Editor): void {
  defineCommand(editor, {
    name: "describe-buffer",
    doc: "Show a buffer's file, state and mode, with buttons that show, save and close it.",
    parameters: [{ name: "buffer", kind: "buffer", prompt: "Describe buffer: " }],
    run: (value) => {
      const buffer = existingBuffer(editor, value ?? null);
      return openCard(editor, "*About*", cardOfBuffer(editor, buffer));
    },
  });
  defineCommand(editor, {
    name: "refresh-card",
    doc: "Read the facts of this card again.",
    run: async () => {
      await cardContentOf(editor.current)?.refresh();
    },
  });
  editor.lisp.defineFunction({
    name: "show-card",
    doc: "Show one thing as a card of that name. FACTS are pairs of a name and a value, or a function that returns them, called again at each refresh and after each action. OPTIONS are :kind, a word shown beside the name, and :actions, pairs of a label and a command or function run with the card's name.",
    parameters: [
      { name: "name", kind: "string" },
      { name: "facts", kind: "expression" },
      rest("options"),
    ],
    run: async (name, facts, ...options) => {
      const title = String(name);
      await openCard(
        editor,
        title,
        cardOfLisp(editor, title, facts ?? null, keywordOptions(options)),
      );
    },
  });
}

function cardOfBuffer(editor: Editor, buffer: Buffer): CardSpec {
  const ifOpen = (run: () => unknown) => () => (isOpenOrSaysSo(editor, buffer) ? run() : undefined);
  const runOnIt = (command: string) => editor.runCommand(command, [buffer], "card");
  return {
    get title() {
      return buffer.name;
    },
    kind: `${buffer.kind.charAt(0).toUpperCase()}${buffer.kind.slice(1)} buffer`,
    facts: () => [
      fileOfBuffer(buffer),
      stateOfBuffer(editor, buffer),
      {
        name: "Mode",
        get value() {
          return modeLabel(editor, buffer.mode);
        },
        run: ifOpen(() => editor.runCommand("describe-mode", undefined, "card")),
      },
    ],
    actions: [
      { label: "Show", run: () => showIfOpen(editor, buffer) },
      { label: "Save", run: ifOpen(() => runOnIt("save-buffers")) },
      {
        label: "Close",
        losesWork: true,
        run: ifOpen(async () => {
          await runOnIt("close-buffers");
          if (!editor.buffers.includes(buffer)) await leaveTheCardOf(editor, buffer);
        }),
      },
    ],
    get from() {
      return calledWhereItIs(editor, buffer);
    },
  };
}

function fileOfBuffer(buffer: Buffer): CardFact {
  return {
    name: "File",
    get value() {
      return buffer.path ?? "No file";
    },
    get isCode() {
      return buffer.path !== undefined;
    },
  };
}

const tonesOfStates: Readonly<Record<string, Tone>> = { "not saved": "warn", running: "ok" };

function stateOfBuffer(editor: Editor, buffer: Buffer): CardFact {
  return {
    name: "State",
    get value() {
      if (!editor.buffers.includes(buffer)) return "closed";
      return editor.stateOf(buffer) ?? (buffer.path === undefined ? "open" : "no changes");
    },
    get tone() {
      return tonesOfStates[this.value];
    },
  };
}

async function leaveTheCardOf(editor: Editor, closed: Buffer): Promise<void> {
  const shown = editor.current;
  if (shown !== undefined && cardContentOf(shown)?.from?.buffer === closed) editor.kill(shown);
  await listContentOf(editor.bufferNamed(bufferListName))?.refresh();
}

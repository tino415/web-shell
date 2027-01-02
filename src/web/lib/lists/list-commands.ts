import type { Buffer, Editor } from "../kernel/contract";
import { completionFrom } from "../kernel/completion";
import { currentNameOf } from "../kernel/former-names";
import { keywordOptions, rest } from "../kernel/natives/arguments";
import type { NativeFunction, Parameter } from "../lisp/contract";
import { isLispFunction, isSymbol, list as lispList, type LispValue } from "../lisp/values";
import {
  bindingRows,
  bufferRows,
  commandListRows,
  functionCard,
  messageRows,
  modeRows,
} from "./help-rows";
import { calledFrom } from "./called-from";
import { listOfLisp } from "./lisp-rows";
import type { ListContent, ListOrder, ListRow, ListSpec } from "./list-content.svelte";
import { openCard } from "./open-card";
import { listContentOf, openList, runRow } from "./open-list";

type Command = Omit<NativeFunction, "interactive" | "category" | "parameters"> & {
  parameters?: readonly Parameter[];
};

export const bufferListName = "*Buffers*";

export function defineListCommands(editor: Editor): void {
  for (const command of helpCommands(editor)) defineCommand(editor, command);
  for (const command of listModeCommands(editor)) defineCommand(editor, command);
  editor.lisp.defineFunction({
    name: "show-list",
    doc: "Show the rows, property lists with :title, :detail, :keys and :command or :action, in a list buffer of that name. OPTIONS are :fields, a list of (keyword label kind) for values the rows carry, :sort, the field the list opens sorted by, :open, a command or function run with a tapped row's title, and :actions, pairs of a label and a command or function run with the marked titles. ROWS can be a function that returns the rows, called again at each refresh and after each action.",
    parameters: [
      { name: "name", kind: "string" },
      { name: "rows", kind: "expression" },
      rest("options"),
    ],
    run: async (name, rows, ...options) => {
      const title = String(name);
      const list = listOfLisp(editor, rows ?? null, keywordOptions(options));
      await openList(editor, title, { title, ...list });
    },
  });
}

function helpCommands(editor: Editor): Command[] {
  return [
    {
      name: "show-buffers",
      doc: "List the open buffers; a tap shows one.",
      run: () => openList(editor, bufferListName, listOfBuffers(editor)),
    },
    {
      name: "show-keys",
      doc: "List every key bound where this command was called.",
      run: () => {
        const from = calledFrom(editor);
        return openList(editor, "*Bindings*", {
          title: `Keys of ${from.buffer?.name ?? "the editor"}`,
          rows: () => bindingRows(editor, from),
          from,
        });
      },
    },
    {
      name: "show-commands",
      doc: "List every command with its category and keys.",
      run: () => {
        const from = calledFrom(editor);
        return openList(editor, "*Commands*", {
          title: "Commands",
          rows: () => commandListRows(editor, from),
          from,
        });
      },
    },
    {
      name: "describe-function",
      doc: "Show what a function does, what it asks, its keys and where it is defined.",
      parameters: [{ name: "function", kind: "function", prompt: "Describe function: " }],
      run: (value) => {
        const from = calledFrom(editor);
        const name = currentNameOf(editor.lisp, functionName(value ?? null));
        return openCard(editor, "*Help*", functionCard(editor, name, from));
      },
    },
    {
      name: "describe-mode",
      doc: "Show the current mode, its parents and their keys.",
      run: () => {
        const from = calledFrom(editor);
        return openList(editor, "*Mode*", {
          title: `Mode of ${from.buffer?.name ?? "no buffer"}`,
          rows: () => modeRows(editor, from),
          from,
        });
      },
    },
    {
      name: "show-messages",
      doc: "Show what the app said and the commands that ran, newest last.",
      run: () => {
        const from = calledFrom(editor);
        return openList(editor, "*Messages*", {
          title: "Messages",
          rows: () => messageRows(editor),
          cursorAtEnd: true,
          from,
        });
      },
    },
  ];
}

function listOfBuffers(editor: Editor): ListSpec {
  const runOnTheBuffers = (command: string) => (marked: readonly ListRow[]) =>
    editor.runCommand(command, [lispList(...buffersOf(editor, marked))], "list");
  return {
    title: "Buffers",
    rows: () => bufferRows(editor),
    fields: [
      { name: "kind", label: "Kind" },
      { name: "folder", label: "Folder" },
      {
        name: "state",
        label: "State",
        kind: "state",
        tones: { "not saved": "warn", running: "ok" },
      },
    ],
    givenOrder: "Recent",
    actions: [
      { label: "About", needsOneRow: true, run: ([row]) => describeBufferOf(editor, row) },
      { label: "Save", run: runOnTheBuffers("save-buffers") },
      { label: "Close", losesWork: true, run: runOnTheBuffers("close-buffers") },
    ],
  };
}

async function describeBufferOf(editor: Editor, row: ListRow | undefined): Promise<void> {
  if (row === undefined) return;
  const [buffer] = buffersOf(editor, [row]);
  if (buffer === undefined) editor.message(`${row.title} is closed`);
  else await editor.runCommand("describe-buffer", [buffer], "list");
}

function buffersOf(editor: Editor, rows: readonly ListRow[]): Buffer[] {
  const ids = new Set(rows.map(({ id }) => id));
  return editor.buffers.filter(({ id }) => ids.has(String(id)));
}

function listModeCommands(editor: Editor): Command[] {
  const list = () => listContentOf(editor.current);
  return [
    {
      name: "select-next-row",
      doc: "Move to the next row.",
      run: () => list()?.moveCursor(1),
    },
    {
      name: "select-previous-row",
      doc: "Move to the previous row.",
      run: () => list()?.moveCursor(-1),
    },
    {
      name: "run-row",
      doc: "Run the row under the cursor.",
      run: () => runRow(editor, list()?.rowAtCursor),
    },
    {
      name: "mark-row",
      doc: "Mark the row under the cursor for the actions of the list.",
      run: () => onRowAtCursor(list(), (shown, row) => shown.mark(row)),
    },
    {
      name: "unmark-row",
      doc: "Take the mark off the row under the cursor.",
      run: () => onRowAtCursor(list(), (shown, row) => shown.unmark(row)),
    },
    {
      name: "unmark-all-rows",
      doc: "Take the marks off all rows.",
      run: () => list()?.unmarkAll(),
    },
    {
      name: "sort-list",
      button: "Sort",
      doc: "Sort the rows by the order picked; picking the one in use turns it round.",
      run: async () => {
        const shown = list();
        if (shown !== undefined) await askForTheOrder(editor, shown);
      },
    },
    {
      name: "filter-list",
      button: "Filter",
      doc: "Show only the rows that hold the text typed in the filter field.",
      run: () => list()?.askForTheFilter(),
    },
    {
      name: "refresh-list",
      button: "Refresh",
      doc: "Build the rows again.",
      run: async () => {
        await list()?.refresh();
      },
    },
    {
      name: "close-list",
      button: "Close",
      doc: "Close this list.",
      run: () => {
        const buffer = editor.current;
        if (listContentOf(buffer) !== undefined) editor.kill(buffer!);
      },
    },
  ];
}

async function askForTheOrder(editor: Editor, list: ListContent): Promise<void> {
  const chosen = await editor.minibuffer.read({
    prompt: "Sort by: ",
    completion: completionFrom(
      list.orders.map((order) => ({ value: order.label, detail: turningOf(list, order) })),
    ),
    requireMatch: true,
  });
  const order = list.orders.find(({ label }) => label === chosen);
  if (order) list.sortBy(order);
}

function turningOf(list: ListContent, order: ListOrder): string | undefined {
  if (order !== list.sortedBy) return undefined;
  return list.isTurnedRound ? "↓ pick again to turn it back" : "↑ pick again to turn it round";
}

function onRowAtCursor(
  list: ListContent | undefined,
  change: (list: ListContent, row: ListRow) => void,
): void {
  if (list?.rowAtCursor !== undefined) change(list, list.rowAtCursor);
}

export function defineCommand(editor: Editor, command: Command): void {
  editor.lisp.defineFunction({
    parameters: [],
    ...command,
    interactive: true,
    category: "Help",
  });
}

function functionName(value: LispValue): string {
  if (isSymbol(value)) return value.name;
  if (isLispFunction(value)) return value.name;
  return String(value);
}

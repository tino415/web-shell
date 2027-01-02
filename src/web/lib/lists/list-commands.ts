import type { Editor } from "../kernel/contract";
import type { NativeFunction, Parameter } from "../lisp/contract";
import { isLispFunction, isSymbol, type LispValue } from "../lisp/values";
import {
  bindingRows,
  bufferRows,
  commandListRows,
  functionRows,
  messageRows,
  modeRows,
} from "./help-rows";
import { calledFrom } from "./called-from";
import { rowsOfLisp } from "./lisp-rows";
import { listContentOf, openList, runRow } from "./open-list";

type Command = Omit<NativeFunction, "interactive" | "category" | "parameters"> & {
  label: string;
  parameters?: readonly Parameter[];
};

export function defineListCommands(editor: Editor): void {
  for (const command of helpCommands(editor)) defineCommand(editor, command);
  for (const command of listModeCommands(editor)) defineCommand(editor, command);
  editor.lisp.defineFunction({
    name: "show-list",
    doc: "Show the rows, property lists with :title, :detail, :keys and :command or :action, in a list buffer of that name.",
    parameters: [
      { name: "name", kind: "string" },
      { name: "rows", kind: "expression" },
    ],
    run: async (name, rows) => {
      const title = String(name);
      await openList(editor, title, { title, rows: () => rowsOfLisp(editor, rows ?? null) });
    },
  });
}

function helpCommands(editor: Editor): Command[] {
  return [
    {
      name: "list-buffers",
      label: "Buffers",
      doc: "List the open buffers; a tap shows one.",
      run: () =>
        openList(editor, "*Buffers*", { title: "Buffers", rows: () => bufferRows(editor) }),
    },
    {
      name: "describe-bindings",
      label: "Keys",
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
      name: "list-commands",
      label: "Commands",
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
      label: "Describe function",
      doc: "Show a function's kind, parameters, documentation and origin.",
      parameters: [{ name: "function", kind: "function", prompt: "Describe function: " }],
      run: (value) => {
        const from = calledFrom(editor);
        const name = functionName(value ?? null);
        return openList(editor, "*Help*", {
          title: name,
          rows: () => functionRows(editor, name, from),
          from,
        });
      },
    },
    {
      name: "describe-mode",
      label: "Describe mode",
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
      name: "view-messages",
      label: "Messages",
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

function listModeCommands(editor: Editor): Command[] {
  const list = () => listContentOf(editor.current);
  return [
    {
      name: "list-next-row",
      label: "Next",
      doc: "Move to the next row.",
      run: () => list()?.moveCursor(1),
    },
    {
      name: "list-previous-row",
      label: "Previous",
      doc: "Move to the previous row.",
      run: () => list()?.moveCursor(-1),
    },
    {
      name: "list-run-row",
      label: "Run",
      doc: "Run the row under the cursor.",
      run: () => runRow(editor, list()?.rowAtCursor),
    },
    {
      name: "list-refresh",
      label: "Refresh",
      doc: "Build the rows again.",
      run: async () => {
        await list()?.refresh();
      },
    },
    {
      name: "list-quit",
      label: "Close",
      doc: "Kill this list buffer.",
      run: () => {
        const buffer = editor.current;
        if (listContentOf(buffer) !== undefined) editor.kill(buffer!);
      },
    },
  ];
}

function defineCommand(editor: Editor, command: Command): void {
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

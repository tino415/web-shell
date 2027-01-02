import type { Editor } from "../kernel/contract";
import type { Parameter } from "../lisp/contract";
import { isList, listToArray, type LispValue } from "../lisp/values";
import type { MachineClient } from "../machine/client";
import * as editing from "./editing-commands";
import {
  findFile,
  requireTextOfAFile,
  revertBuffer,
  saveBuffer,
  saveEachBuffer,
  scratchBuffer,
  writeFile,
} from "./file-commands";
import * as kills from "./kill-commands";
import * as motion from "./motion-commands";
import { isearch, replaceString, type SearchMemory } from "./search-commands";
import { currentTextTarget, requireWritable, type TextTarget } from "./target";

type Category = "Editing" | "Search" | "Files";

interface CommandSpec {
  name: string;
  button?: string;
  doc: string;
  category: Category;
  parameters?: readonly Parameter[];
}

interface TextCommand extends CommandSpec {
  edits?: boolean;
  run: (target: TextTarget, ...args: LispValue[]) => unknown;
}

interface GlobalCommand extends CommandSpec {
  run: (...args: LispValue[]) => unknown;
}

export interface CommandContext {
  editor: Editor;
  machine: MachineClient;
  search: SearchMemory;
}

export function defineCommands(context: CommandContext): void {
  const { editor } = context;
  for (const command of textCommands(context)) {
    define(editor, command, (...args) => {
      const target = currentTextTarget(editor);
      if (command.edits) requireWritable(target);
      return reported(editor, command.run(target, ...args));
    });
  }
  for (const command of globalCommands(context)) define(editor, command, command.run);
}

function define(editor: Editor, spec: CommandSpec, run: (...args: LispValue[]) => unknown): void {
  editor.lisp.defineFunction({
    name: spec.name,
    doc: spec.doc,
    button: spec.button,
    category: spec.category,
    parameters: spec.parameters ?? [],
    interactive: true,
    run,
  });
}

async function reported(editor: Editor, result: unknown): Promise<null> {
  const value = await result;
  if (typeof value === "string") editor.message(value);
  return null;
}

const moving = (
  name: string,
  doc: string,
  run: (text: TextTarget["text"]) => void,
): TextCommand => ({ name, doc, category: "Editing", run: ({ text }) => run(text) });

const editingWith = (
  name: string,
  doc: string,
  run: (text: TextTarget["text"]) => unknown,
): TextCommand => ({
  name,
  doc,
  category: "Editing",
  edits: true,
  run: ({ text }) => run(text),
});

const killing = (
  name: string,
  doc: string,
  run: (text: TextTarget["text"], ring: Editor["killRing"]) => void,
  edits = true,
): TextCommand => ({
  name,
  doc,
  category: "Editing",
  edits,
  run: ({ editor, text }) => run(text, editor.killRing),
});

function textCommands({ machine, editor, search }: CommandContext): TextCommand[] {
  const files = { editor, machine };
  return [
    moving("move-right", "Move the cursor one character forward.", motion.forwardChar),
    moving("move-left", "Move the cursor one character back.", motion.backwardChar),
    moving("move-down", "Move the cursor to the next line.", motion.nextLine),
    moving("move-up", "Move the cursor to the previous line.", motion.previousLine),
    {
      ...moving(
        "move-to-line-start",
        "Move the cursor to the start of the line.",
        motion.moveBeginningOfLine,
      ),
      button: "Home",
    },
    {
      ...moving(
        "move-to-line-end",
        "Move the cursor to the end of the line.",
        motion.moveEndOfLine,
      ),
      button: "End",
    },
    moving("move-to-next-word", "Move the cursor after the next word.", motion.forwardWord),
    moving(
      "move-to-previous-word",
      "Move the cursor to the start of the word.",
      motion.backwardWord,
    ),
    moving("move-to-top", "Move the cursor to the start of the buffer.", motion.beginningOfBuffer),
    moving("move-to-bottom", "Move the cursor to the end of the buffer.", motion.endOfBuffer),
    moving("move-to-next-page", "Show the next page of text.", motion.scrollUpCommand),
    moving("move-to-previous-page", "Show the previous page of text.", motion.scrollDownCommand),
    moving("center-view", "Scroll so that the cursor is in the middle.", motion.recenter),
    {
      name: "move-to-line",
      doc: "Move the cursor to the start of line LINE.",
      category: "Editing",
      parameters: [{ name: "line", kind: "number", prompt: "Move to line: " }],
      run: ({ text }, line) => motion.gotoLine(text, Number(line)),
    },
    editingWith("delete-character", "Delete the character after the cursor.", editing.deleteChar),
    killing("cut-word", "Cut the text up to the end of the next word.", kills.killWord),
    killing("cut-word-back", "Cut the text back to the start of the word.", kills.backwardKillWord),
    killing(
      "cut-to-line-end",
      "Cut the rest of the line, or the newline when only blanks follow.",
      kills.killLine,
    ),
    killing("cut", "Cut the text between the mark and the cursor.", kills.killRegion),
    killing("copy", "Copy the text between the mark and the cursor.", kills.killRingSave, false),
    killing("paste", "Insert the text that was cut or copied last.", kills.yank),
    killing(
      "paste-older",
      "Replace the text just pasted with one cut or copied before it.",
      kills.yankPop,
    ),
    {
      ...moving("set-mark", "Set the mark at the cursor and start a region.", (text) => {
        editor.message(editing.setMarkCommand(text));
      }),
      button: "Mark",
    },
    moving(
      "swap-cursor-and-mark",
      "Put the cursor where the mark is and the mark where the cursor was.",
      editing.exchangePointAndMark,
    ),
    moving(
      "select-all",
      "Put the cursor at the start and the mark at the end.",
      editing.markWholeBuffer,
    ),
    {
      name: "quit-and-deselect",
      button: "Quit",
      doc: "Deactivate the mark, clear the search matches and quit.",
      category: "Editing",
      run: async ({ editor: e, text }) => {
        text.deactivateMark();
        text.highlight(undefined);
        if (e.lisp.functionNamed("quit")) await e.lisp.call("quit", []);
      },
    },
    editingWith("insert-newline-after", "Insert a newline after the cursor.", editing.openLine),
    editingWith(
      "swap-characters",
      "Swap the characters around the cursor.",
      editing.transposeCharacters,
    ),
    editingWith("undo", "Undo the last change.", editing.undoChange),
    editingWith("redo", "Redo the last undone change.", editing.redoChange),
    editingWith(
      "toggle-comment",
      "Comment or uncomment the line or the region.",
      editing.commentDwim,
    ),
    editingWith("indent", "Indent the line, or insert a tab.", editing.indentForTabCommand),
    editingWith("insert-newline", "Insert a newline and indent.", editing.newline),
    {
      name: "search",
      doc: "Search forward for a text read in the minibuffer.",
      category: "Search",
      run: ({ editor: e, text }) => isearch(e, text, search, "forward"),
    },
    {
      name: "search-back",
      doc: "Search backward for a text read in the minibuffer.",
      category: "Search",
      run: ({ editor: e, text }) => isearch(e, text, search, "backward"),
    },
    {
      name: "replace",
      doc: "Replace a text with another from the cursor to the end.",
      category: "Search",
      edits: true,
      run: ({ editor: e, text }) => replaceString(e, text),
    },
    {
      name: "save",
      doc: "Save the buffer in its file, then call each function of after-save-hook with the buffer.",
      category: "Files",
      run: (target) => saveBuffer(files, target),
    },
    {
      name: "save-as",
      doc: "Write the buffer to FILE and visit it.",
      category: "Files",
      parameters: [{ name: "file", kind: "file", optional: true }],
      run: async (target, file = null) => {
        requireTextOfAFile(target);
        await writeFile(files, target, String(file ?? (await editor.readParameter(saveAsFile))));
      },
    },
    {
      name: "revert",
      doc: "Read the buffer's file again, dropping unsaved changes.",
      category: "Files",
      run: (target) => revertBuffer(files, target),
    },
  ];
}

const saveAsFile: Parameter = { name: "file", kind: "file", prompt: "Save as: " };

function globalCommands({ editor, machine }: CommandContext): GlobalCommand[] {
  return [
    {
      name: "open-file",
      doc: "Open FILE in a buffer, or the folder it names.",
      category: "Files",
      parameters: [{ name: "file", kind: "file", prompt: "Open file: " }],
      run: async (file) => {
        await findFile({ editor, machine }, String(file));
        return null;
      },
    },
    {
      name: "save-buffers",
      doc: "Save each buffer of NAMES, a name or a list of names, that has a file and changes.",
      category: "Files",
      parameters: [{ name: "names", kind: "buffer", prompt: "Save buffer: " }],
      run: async (names) => {
        const each = isList(names) ? listToArray(names) : [names];
        await saveEachBuffer({ editor, machine }, each);
        return null;
      },
    },
    {
      name: "open-scratch",
      doc: "Show the *scratch* buffer for Lisp.",
      category: "Files",
      run: async () => {
        await scratchBuffer(editor);
        return null;
      },
    },
  ];
}

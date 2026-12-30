import type { Editor } from "../kernel/contract";
import type { Parameter } from "../lisp/contract";
import type { LispValue } from "../lisp/values";
import type { MachineClient } from "../machine/client";
import * as editing from "./editing-commands";
import { findFile, revertBuffer, saveBuffer, scratchBuffer, writeFile } from "./file-commands";
import * as kills from "./kill-commands";
import * as motion from "./motion-commands";
import { isearch, replaceString, type SearchMemory } from "./search-commands";
import { currentTextTarget, requireWritable, type TextTarget } from "./target";

type Category = "Editing" | "Search" | "Files";

interface CommandSpec {
  name: string;
  label: string;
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
    label: spec.label,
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
  label: string,
  doc: string,
  run: (text: TextTarget["text"]) => void,
): TextCommand => ({ name, label, doc, category: "Editing", run: ({ text }) => run(text) });

const editingWith = (
  name: string,
  label: string,
  doc: string,
  run: (text: TextTarget["text"]) => unknown,
): TextCommand => ({
  name,
  label,
  doc,
  category: "Editing",
  edits: true,
  run: ({ text }) => run(text),
});

const killing = (
  name: string,
  label: string,
  doc: string,
  run: (text: TextTarget["text"], ring: Editor["killRing"]) => void,
  edits = true,
): TextCommand => ({
  name,
  label,
  doc,
  category: "Editing",
  edits,
  run: ({ editor, text }) => run(text, editor.killRing),
});

function textCommands({ machine, editor, search }: CommandContext): TextCommand[] {
  const files = { editor, machine };
  return [
    moving("forward-char", "Right", "Move the point one character forward.", motion.forwardChar),
    moving("backward-char", "Left", "Move the point one character back.", motion.backwardChar),
    moving("next-line", "Down", "Move the point to the next line.", motion.nextLine),
    moving("previous-line", "Up", "Move the point to the previous line.", motion.previousLine),
    moving(
      "move-beginning-of-line",
      "Home",
      "Move the point to the start of the line.",
      motion.moveBeginningOfLine,
    ),
    moving(
      "move-end-of-line",
      "End",
      "Move the point to the end of the line.",
      motion.moveEndOfLine,
    ),
    moving("forward-word", "Word right", "Move the point after the next word.", motion.forwardWord),
    moving(
      "backward-word",
      "Word left",
      "Move the point to the start of the word.",
      motion.backwardWord,
    ),
    moving(
      "beginning-of-buffer",
      "Top",
      "Move the point to the start of the buffer.",
      motion.beginningOfBuffer,
    ),
    moving(
      "end-of-buffer",
      "Bottom",
      "Move the point to the end of the buffer.",
      motion.endOfBuffer,
    ),
    moving("scroll-up-command", "Page down", "Show the next page of text.", motion.scrollUpCommand),
    moving(
      "scroll-down-command",
      "Page up",
      "Show the previous page of text.",
      motion.scrollDownCommand,
    ),
    moving("recenter", "Recenter", "Scroll so that the point is in the middle.", motion.recenter),
    {
      name: "goto-line",
      label: "Go to line",
      doc: "Move the point to the start of line LINE.",
      category: "Editing",
      parameters: [{ name: "line", kind: "number", prompt: "Goto line: " }],
      run: ({ text }, line) => motion.gotoLine(text, Number(line)),
    },
    editingWith(
      "delete-char",
      "Delete",
      "Delete the character after the point.",
      editing.deleteChar,
    ),
    killing(
      "kill-word",
      "Kill word",
      "Kill the text up to the end of the next word.",
      kills.killWord,
    ),
    killing(
      "backward-kill-word",
      "Kill word back",
      "Kill the text back to the start of the word.",
      kills.backwardKillWord,
    ),
    killing(
      "kill-line",
      "Kill line",
      "Kill the rest of the line, or the newline when only blanks follow.",
      kills.killLine,
    ),
    killing(
      "kill-region",
      "Cut",
      "Kill the text between the mark and the point.",
      kills.killRegion,
    ),
    killing(
      "kill-ring-save",
      "Copy",
      "Save the region in the kill ring without deleting it.",
      kills.killRingSave,
      false,
    ),
    killing("yank", "Paste", "Insert the last killed text.", kills.yank),
    killing(
      "yank-pop",
      "Paste older",
      "Replace the text just yanked with an older kill.",
      kills.yankPop,
    ),
    moving("set-mark-command", "Mark", "Set the mark at the point and start a region.", (text) => {
      editor.message(editing.setMarkCommand(text));
    }),
    moving(
      "exchange-point-and-mark",
      "Swap mark",
      "Put the point where the mark is and the mark where the point was.",
      editing.exchangePointAndMark,
    ),
    moving(
      "mark-whole-buffer",
      "Select all",
      "Put the point at the start and the mark at the end.",
      editing.markWholeBuffer,
    ),
    {
      name: "text-keyboard-quit",
      label: "Quit",
      doc: "Deactivate the mark, clear the search matches and quit.",
      category: "Editing",
      run: async ({ editor: e, text }) => {
        text.deactivateMark();
        text.highlight(undefined);
        if (e.lisp.functionNamed("keyboard-quit")) await e.lisp.call("keyboard-quit", []);
      },
    },
    editingWith("open-line", "Open line", "Insert a newline after the point.", editing.openLine),
    editingWith(
      "transpose-chars",
      "Transpose",
      "Swap the characters around the point.",
      editing.transposeCharacters,
    ),
    editingWith("undo", "Undo", "Undo the last change.", editing.undoChange),
    editingWith("redo", "Redo", "Redo the last undone change.", editing.redoChange),
    editingWith(
      "comment-dwim",
      "Comment",
      "Comment or uncomment the line or the region.",
      editing.commentDwim,
    ),
    editingWith(
      "indent-for-tab-command",
      "Indent",
      "Indent the line, or insert a tab.",
      editing.indentForTabCommand,
    ),
    editingWith("newline", "Newline", "Insert a newline and indent.", editing.newline),
    {
      name: "isearch-forward",
      label: "Search",
      doc: "Search forward for a text read in the minibuffer.",
      category: "Search",
      run: ({ editor: e, text }) => isearch(e, text, search, "forward"),
    },
    {
      name: "isearch-backward",
      label: "Search back",
      doc: "Search backward for a text read in the minibuffer.",
      category: "Search",
      run: ({ editor: e, text }) => isearch(e, text, search, "backward"),
    },
    {
      name: "replace-string",
      label: "Replace",
      doc: "Replace a text with another from the point to the end.",
      category: "Search",
      edits: true,
      run: ({ editor: e, text }) => replaceString(e, text),
    },
    {
      name: "save-buffer",
      label: "Save",
      doc: "Save the buffer in its file, then call each function of after-save-hook with the buffer.",
      category: "Files",
      run: (target) => saveBuffer(files, target),
    },
    {
      name: "write-file",
      label: "Save as",
      doc: "Write the buffer to FILE and visit it.",
      category: "Files",
      parameters: [{ name: "file", kind: "file", prompt: "Write file: " }],
      run: (target, file) => writeFile(files, target, String(file)),
    },
    {
      name: "revert-buffer",
      label: "Revert",
      doc: "Read the buffer's file again, dropping unsaved changes.",
      category: "Files",
      run: (target) => revertBuffer(files, target),
    },
  ];
}

function globalCommands({ editor, machine }: CommandContext): GlobalCommand[] {
  return [
    {
      name: "find-file",
      label: "Open",
      doc: "Open FILE in a buffer, or the folder it names.",
      category: "Files",
      parameters: [{ name: "file", kind: "file", prompt: "Find file: " }],
      run: async (file) => {
        await findFile({ editor, machine }, String(file));
        return null;
      },
    },
    {
      name: "scratch-buffer",
      label: "Scratch",
      doc: "Show the *scratch* buffer for Lisp.",
      category: "Files",
      run: async () => {
        await scratchBuffer(editor);
        return null;
      },
    },
  ];
}

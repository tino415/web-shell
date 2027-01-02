import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineAppCommands } from "../app/app-commands";
import { diagramFeature } from "../diagram";
import { MemoryStyleStore } from "../diagram/fake-editor.svelte";
import { firstStepsIn } from "../diagram/first-steps-variable.svelte";
import { paletteCandidates } from "../diagram/palette";
import type { Candidate, Editor, Mode } from "../kernel/contract";
import { Keymap } from "../kernel/keymap";
import { ModeTable } from "../kernel/modes.svelte";
import { minibufferOpens } from "../kernel/test-support";
import { intern } from "../lisp";
import { nameAsWords } from "../lisp/shown-name";
import type { CardContent } from "../lists/card-content.svelte";
import type { ListContent, ListRow } from "../lists/list-content.svelte";
import { textFeature } from "../text";
import { createFakeMachine } from "../text/fake-machine";
import { createTextBuffer } from "../text/text-buffers";
import { box, FakeShell, sessionOn } from "./fake-shell";
import { installInitFile } from "./init-file";

const renamed: readonly (readonly [former: string, current: string])[] = [
  ["kill-buffer", "close-buffer"],
  ["next-buffer", "switch-to-next-buffer"],
  ["previous-buffer", "switch-to-previous-buffer"],
  ["keyboard-quit", "quit"],
  ["execute-extended-command", "run-command"],
  ["where-is", "find-key"],
  ["eval-expression", "evaluate-expression"],
  ["minibuffer-accept", "accept-answer"],
  ["minibuffer-complete", "complete-answer"],
  ["minibuffer-next", "select-next-answer"],
  ["minibuffer-previous", "select-previous-answer"],
  ["forward-char", "move-right"],
  ["backward-char", "move-left"],
  ["next-line", "move-down"],
  ["previous-line", "move-up"],
  ["forward-word", "move-to-next-word"],
  ["backward-word", "move-to-previous-word"],
  ["move-beginning-of-line", "move-to-line-start"],
  ["move-end-of-line", "move-to-line-end"],
  ["beginning-of-buffer", "move-to-top"],
  ["end-of-buffer", "move-to-bottom"],
  ["scroll-up-command", "move-to-next-page"],
  ["scroll-down-command", "move-to-previous-page"],
  ["goto-line", "move-to-line"],
  ["recenter", "center-view"],
  ["delete-char", "delete-character"],
  ["kill-word", "cut-word"],
  ["backward-kill-word", "cut-word-back"],
  ["kill-line", "cut-to-line-end"],
  ["kill-region", "cut"],
  ["kill-ring-save", "copy"],
  ["yank", "paste"],
  ["yank-pop", "paste-older"],
  ["set-mark-command", "set-mark"],
  ["exchange-point-and-mark", "swap-cursor-and-mark"],
  ["mark-whole-buffer", "select-all"],
  ["text-keyboard-quit", "quit-and-deselect"],
  ["open-line", "insert-newline-after"],
  ["newline", "insert-newline"],
  ["transpose-chars", "swap-characters"],
  ["comment-dwim", "toggle-comment"],
  ["indent-for-tab-command", "indent"],
  ["isearch-forward", "search"],
  ["isearch-backward", "search-back"],
  ["replace-string", "replace"],
  ["find-file", "open-file"],
  ["open-directory", "open-folder"],
  ["scratch-buffer", "open-scratch"],
  ["save-buffer", "save"],
  ["write-file", "save-as"],
  ["revert-buffer", "revert"],
  ["files-refresh", "refresh-files"],
  ["edit-init-file", "open-init-file"],
  ["shell", "start-shell"],
  ["machines-and-settings", "show-machines-and-settings"],
  ["web-shell-version", "show-version"],
  ["list-buffers", "show-buffers"],
  ["describe-bindings", "show-keys"],
  ["list-commands", "show-commands"],
  ["view-messages", "show-messages"],
  ["list-next-row", "select-next-row"],
  ["list-previous-row", "select-previous-row"],
  ["list-run-row", "run-row"],
  ["list-refresh", "refresh-list"],
  ["list-quit", "close-list"],
  ["diagram-show", "show-as-diagram"],
  ["diagram-show-text", "show-as-text"],
  ["diagram-cycle-style", "switch-diagram-style"],
  ["diagram-next-step", "select-next-step"],
  ["diagram-previous-step", "select-previous-step"],
  ["diagram-add", "add-to-diagram"],
  ["diagram-edit-step", "edit-step"],
  ["diagram-delete-step", "delete-step"],
  ["diagram-move-step-up", "move-step-up"],
  ["diagram-move-step-down", "move-step-down"],
  ["diagram-toggle-fold", "toggle-fold"],
];

const unchanged = [
  "switch-to-buffer",
  "describe-key",
  "undo",
  "redo",
  "manage-files",
  "load-init-file",
  "set-text-size",
  "set-slide-list",
  "set-notifications",
  "log-out",
  "reload-app",
  "reconnect",
  "describe-function",
  "describe-mode",
];

const ofTheLists = [
  "sort-list",
  "filter-list",
  "mark-row",
  "unmark-row",
  "unmark-all-rows",
  "close-buffers",
  "save-buffers",
];

const buttonTexts = {
  "run-command": "Command",
  "switch-to-buffer": "Buffer",
  "quit-and-deselect": "Quit",
  "set-mark": "Mark",
  "move-to-line-start": "Home",
  "move-to-line-end": "End",
  "close-buffer": "Close",
  "close-list": "Close",
  "refresh-files": "Refresh",
  "refresh-list": "Refresh",
  "sort-list": "Sort",
  "filter-list": "Filter",
  "show-as-diagram": "Diagram",
  "show-as-text": "Text",
  "switch-diagram-style": "Style",
  "load-init-file": "Load",
};

const ofTheCards = ["refresh-card", "describe-buffer"];

const ofTheForm = ["previous-question"];

const ofTheLines = ["shell-run", "run-again"];
const theCommands = [
  ...renamed.map(([, current]) => current),
  ...unchanged,
  ...ofTheLists,
  ...ofTheCards,
  ...ofTheForm,
  ...ofTheLines,
].toSorted();
const theCommandsAsWords = theCommands.map(nameAsWords);

let fake: FakeShell;
let editor: Editor;
const defineMode = vi.spyOn(ModeTable.prototype, "defineMode");
const defineKeymap = vi.spyOn(ModeTable.prototype, "defineKeymap");

beforeEach(async () => {
  defineMode.mockClear();
  defineKeymap.mockClear();
  fake = await FakeShell.with([sessionOn(box, "s1")]);
  ({ editor } = fake);
  const { machine } = createFakeMachine();
  defineAppCommands(editor, { buildId: "abc1234", reload: () => {}, reconnect: () => {} });
  await textFeature({ machine }).install(editor);
  await diagramFeature({ styles: new MemoryStyleStore() }).install(editor);
  installInitFile({ editor, machine });
});

afterEach(() => fake.stop());

function commands() {
  return editor.lisp.describeFunctions().filter(({ kind }) => kind === "command");
}

async function showAText(): Promise<void> {
  editor.show(await createTextBuffer(editor, { name: "notes.txt", text: "one" }));
}

async function answersOf(command: string): Promise<readonly Candidate[]> {
  const running = editor.runCommand(command);
  await minibufferOpens(editor);
  const { candidates } = editor.minibuffer.active!;
  editor.minibuffer.quit();
  await running;
  return candidates;
}

async function rowsOf(command: string, args?: Parameters<Editor["runCommand"]>[1]) {
  await editor.runCommand(command, args);
  return (editor.current!.content as ListContent).rows;
}

function titlesWithKeys(rows: readonly ListRow[]): string[] {
  return rows.filter(({ keys }) => keys !== undefined).map(({ title }) => title);
}

function commandsOfTheSheetAfter(prefix: string): string[] {
  editor.keys.pressFromKeyboard(prefix);
  const choices = editor.keys.continuations.filter(({ isPrefix }) => !isPrefix);
  editor.keys.pressFromKeyboard("C-g");
  return choices.map(({ label }) => label);
}

describe("one name for every command", () => {
  it("the app defines the 102 commands of the plan and no other", () => {
    expect(theCommands).toHaveLength(102);
    expect(
      commands()
        .map(({ name }) => name)
        .toSorted(),
    ).toEqual(theCommands);
  });

  it("no command carries a label", () => {
    for (const description of commands())
      expect(description, description.name).not.toHaveProperty("label");
  });

  it("only the sixteen commands of the key rows carry a button text", () => {
    const withAButton = commands().filter(({ button }) => button !== undefined);
    expect(Object.fromEntries(withAButton.map(({ name, button }) => [name, button]))).toEqual(
      buttonTexts,
    );
  });

  it("no two commands show the same text", () => {
    expect(new Set(commands().map(({ name }) => nameAsWords(name).toLowerCase())).size).toBe(102);
  });

  it("an old name among the first steps of the diagram keeps its place", async () => {
    await editor.lisp.evaluateSource("(setq diagram-first-steps '(find-file))", "test.lisp");
    const [first] = paletteCandidates(
      {
        place: "inside",
        described: editor.lisp.describeFunctions(),
        firstSteps: firstStepsIn(editor),
      },
      "",
    );
    expect(first).toMatchObject({ value: "open-file", label: "Open file" });
  });
});

describe("every list shows a command by its name as words", () => {
  it.each(["run-command", "find-key"])("the answers of %s", async (command) => {
    await showAText();
    const answers = await answersOf(command);
    expect(answers.map(({ value }) => value).toSorted()).toEqual(theCommandsAsWords.toSorted());
    for (const answer of answers) expect(answer).not.toHaveProperty("label");
  });

  it("the rows of show-commands", async () => {
    const rows = await rowsOf("show-commands");
    expect(rows.map(({ title }) => title).toSorted()).toEqual(theCommandsAsWords.toSorted());
  });

  it("the card of describe-function, with its button Run", async () => {
    for (const name of theCommands) {
      await editor.runCommand("describe-function", [intern(name)]);
      const { title, actions } = editor.current!.content as CardContent;
      expect(title).toBe(nameAsWords(name));
      expect(actions.map(({ label }) => label)).toEqual(["Run"]);
    }
  });

  it.each(["show-keys", "describe-mode"])(
    "the rows of %s in a text and in a list",
    async (list) => {
      await showAText();
      const inAText = titlesWithKeys(await rowsOf(list));
      await editor.runCommand("show-buffers");
      const inAList = titlesWithKeys(await rowsOf(list));
      for (const titles of [inAText, inAList]) {
        expect(titles.length).toBeGreaterThan(0);
        expect(theCommandsAsWords).toEqual(expect.arrayContaining(titles));
      }
    },
  );

  it.each(["C-x", "C-h"])("the sheet after %s", async (prefix) => {
    await showAText();
    const shown = commandsOfTheSheetAfter(prefix);
    expect(shown.length).toBeGreaterThan(0);
    expect(theCommandsAsWords).toEqual(expect.arrayContaining(shown));
  });

  it("the command rows of the diagram's palette", () => {
    const described = editor.lisp.describeFunctions();
    const rows = paletteCandidates({ place: "outside", described }, "");
    for (const name of theCommands)
      expect(rows.find(({ value }) => value === name)?.label).toBe(nameAsWords(name));
  });

  it("the row of a command in Messages", async () => {
    await editor.runCommand("show-version");
    const rows = await rowsOf("show-messages");
    expect(rows[0]).toMatchObject({
      title: "Show version",
      detail: expect.stringMatching(/^Built in, [\d:]+$/),
    });
  });

  it("the sentences of describe-key and find-key", async () => {
    await showAText();
    const describing = editor.runCommand("describe-key");
    for (const stroke of ["C-x", "C-f"]) editor.keys.pressFromKeyboard(stroke);
    await describing;
    expect(editor.echo).toMatch(/^C-x C-f runs Open file/);
    for (const name of ["open-file", "find-file"]) {
      editor.clearEcho();
      await editor.runCommand("find-key", [intern(name)]);
      expect(editor.echo).toBe("Open file is on C-x C-f");
    }
  });
});

describe("the old names", () => {
  it("each of the 76 old names runs the command of its new name and is listed nowhere", async () => {
    expect(renamed).toHaveLength(76);
    const { lisp } = editor;
    for (const [former, current] of renamed) {
      expect(lisp.describeFunction(former), former).toBeDefined();
      expect(lisp.describeFunction(former), former).toEqual(lisp.describeFunction(current));
      expect(lisp.functionNamed(former), former).toBe(lisp.functionNamed(current));
    }
    const answers = (await answersOf("run-command")).map(({ value }) => value);
    for (const [former] of renamed) expect(answers).not.toContain(nameAsWords(former));
    await lisp.evaluateSource("(list-buffers)", "test.lisp");
    expect(editor.current?.name).toBe("*Buffers*");
  });

  it("an old name runs the app's command where a command of your own has the new name", async () => {
    await editor.lisp.evaluateSource(
      `(defvar own-runs 0)
(defcommand show-buffers () (setq own-runs (+ own-runs 1)))
(define-key ctl-x-map "9" 'list-buffers)
(add-to-list 'touch-row 'list-buffers)`,
      "init.lisp",
    );
    const onTheRow = editor.touchRow.map(entryOf);
    expect(onTheRow).toContainEqual({ command: "list-buffers" });

    await editor.runCommand("list-buffers");
    expect(editor.current?.name).toBe("*Buffers*");
    await editor.runCommand("close-list");
    editor.keys.pressFromKeyboard("C-x");
    editor.keys.pressFromKeyboard("9");
    await vi.waitFor(() => expect(editor.current?.name).toBe("*Buffers*"));
    expect(editor.lisp.variable("own-runs")).toBe(0);
  });

  it("no key and no key row of the app names a command outside these", () => {
    const modes = defineMode.mock.results.map(({ value }) => value as Mode);
    const keymaps = [
      ...defineKeymap.mock.results.map(({ value }) => value as Keymap),
      ...modes.map(({ keymap }) => keymap),
    ];
    const onKeys = keymaps
      .flatMap((keymap) => keymap.entries())
      .flatMap(({ target }) => (target.kind === "command" ? [target.command] : []));
    const onRows = [
      ...modes.flatMap(({ touchRow }) => touchRow),
      ...editor.touchRow.map(entryOf),
    ].flatMap((entry) => ("command" in entry ? [entry.command] : []));
    expect(onKeys.length).toBeGreaterThan(90);
    expect(onRows.length).toBeGreaterThan(20);
    expect(theCommands).toEqual(expect.arrayContaining([...onKeys, ...onRows]));
  });
});

function entryOf({ entry }: Editor["touchRow"][number]) {
  return entry;
}

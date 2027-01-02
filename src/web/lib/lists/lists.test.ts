import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEditor } from "../screen/fake-editor.svelte";
import { intern, list as lispList } from "../lisp/values";
import { createEditor } from "../kernel/start";
import { answer, evaluate, minibufferOpens } from "../kernel/test-support";
import { messageRows } from "./help-rows";
import type { CardContent } from "./card-content.svelte";
import { listsFeature } from "./index";
import type { ListContent } from "./list-content.svelte";
import { runActionOnMarked, runRow } from "./open-list";

async function installed() {
  const editor = new FakeEditor();
  await listsFeature().install(editor);
  return editor;
}

function shownList(editor: FakeEditor): ListContent {
  return editor.current?.content as ListContent;
}

function shownCard(editor: FakeEditor): CardContent {
  return editor.current?.content as CardContent;
}

function shownRows(editor: FakeEditor) {
  return shownList(editor).rows.map(({ title, detail, keys }) => ({ title, detail, keys }));
}

describe("listsFeature", () => {
  it("registers the list kind that is not saved, its view, and loads its Lisp", async () => {
    const editor = await installed();
    expect(listsFeature().views).toHaveProperty("list");
    expect(editor.bufferKinds.get("list")?.saved?.(undefined as never)).toBeUndefined();
    expect(editor.loaded.map((load) => load.origin)).toEqual(["lists.lisp"]);
    expect(editor.loaded[0]?.source).toContain('(define-mode \'list-mode :label "List"');
  });

  it("defines its commands as interactive natives of the Help category", async () => {
    const editor = await installed();
    for (const name of [
      "show-buffers",
      "show-keys",
      "show-commands",
      "describe-function",
      "describe-mode",
      "show-messages",
      "refresh-list",
      "close-list",
      "sort-list",
      "filter-list",
      "mark-row",
      "unmark-row",
      "unmark-all-rows",
    ]) {
      const native = editor.lisp.natives.get(name);
      expect(native?.interactive, name).toBe(true);
      expect(native?.category, name).toBe("Help");
    }
  });

  it("registers the card kind that is not saved and its view", async () => {
    const editor = await installed();
    expect(listsFeature().views).toHaveProperty("card");
    expect(editor.bufferKinds.get("card")?.saved?.(undefined as never)).toBeUndefined();
  });

  it("closes a list by a button no other of the row is named like", async () => {
    const editor = await installed();
    expect(editor.lisp.natives.get("close-list")?.button).toBe("Close");
  });

  it("lists the buffers with kind, folder and state, and shows the tapped one", async () => {
    const editor = await installed();
    editor.defineMode({ name: "text-mode", label: "Text" });
    const notes = editor.createBuffer({
      kind: "text",
      name: "notes.txt",
      mode: "text-mode",
      content: {},
      path: "/w/notes.txt",
      directory: "/w",
    });
    notes.modified = true;
    notes.directory = "/elsewhere";
    editor.show(notes);
    await editor.lisp.run("show-buffers");
    expect(editor.current?.name).toBe("*Buffers*");
    expect(editor.current?.readOnly).toBe(true);
    expect(shownList(editor).rows.map(({ title, fields }) => ({ title, ...fields }))).toEqual([
      { title: "notes.txt", kind: "Text", folder: "/w", state: "not saved" },
      { title: "*Buffers*", kind: "list-mode", folder: undefined, state: undefined },
    ]);
    await shownList(editor).rows[0]?.run?.();
    expect(editor.current).toBe(notes);
  });

  it("does not bring back a buffer closed since the list was made", async () => {
    const editor = await installed();
    const notes = editor.createBuffer({ kind: "text", name: "notes.txt", mode: "m", content: {} });
    editor.show(notes);
    await editor.lisp.run("show-buffers");
    const [row] = shownList(editor).rows;
    editor.kill(notes);
    await row?.run?.();
    expect(editor.buffers.map(({ name }) => name)).toEqual(["*Buffers*"]);
    expect(editor.messages).toEqual(["notes.txt is closed"]);
  });

  it.each([
    ["show-keys", "*Bindings*", "Close buffer"],
    ["show-commands", "*Commands*", "Close buffer"],
    ["describe-mode", "*Mode*", "Close buffer"],
  ])("runs no row of %s once its buffer is closed", async (command, listName, title) => {
    const editor = await installed();
    editor.defineMode({ name: "text-mode", label: "Text" });
    editor.modeNamed("text-mode")!.keymap.bind("C-x k", "close-buffer");
    editor.lisp.descriptions.push({
      name: "close-buffer",
      kind: "command",
      doc: "",
      parameters: [],
      native: true,
    });
    const notes = editor.createBuffer({
      kind: "text",
      name: "notes.txt",
      mode: "text-mode",
      content: {},
    });
    editor.show(notes);
    await editor.lisp.run(command, intern("close-buffer"));
    const row = shownList(editor).rows.find((shown) => shown.title === title);
    editor.kill(notes);
    await row?.run?.();
    expect(editor.commandNames).toEqual([]);
    expect(editor.messages).toEqual(["notes.txt is closed"]);
    expect(editor.current?.name).toBe(listName);
  });

  it("does not run the described command once its buffer is closed", async () => {
    const editor = await installed();
    const notes = editor.createBuffer({ kind: "text", name: "notes.txt", mode: "m", content: {} });
    editor.show(notes);
    await editor.lisp.run("describe-function", intern("show-buffers"));
    editor.kill(notes);
    await shownCard(editor).actions[0]!.run();
    expect(editor.commandNames).toEqual([]);
    expect(editor.messages).toEqual(["notes.txt is closed"]);
    expect(editor.current?.name).toBe("*Help*");
  });

  it("reuses the list buffer of the same name", async () => {
    const editor = await installed();
    await editor.lisp.run("show-messages");
    await editor.lisp.run("show-messages");
    expect(editor.buffers.filter((buffer) => buffer.name.startsWith("*Messages*"))).toHaveLength(1);
  });

  it("describes the bindings of the buffer it was called from, and runs a tapped one there", async () => {
    const editor = await installed();
    editor.defineMode({ name: "text-mode", label: "Text" });
    editor.modeNamed("text-mode")!.keymap.bind("C-c C-c", "check");
    editor.globalMap.bind("C-x C-s", "save");
    editor.lisp.descriptions.push({
      name: "save",
      kind: "command",
      doc: "Save the buffer.\nMore words.",
      parameters: [],
      native: true,
    });
    const notes = editor.createBuffer({
      kind: "text",
      name: "notes",
      mode: "text-mode",
      content: {},
    });
    editor.show(notes);
    await editor.lisp.run("show-keys");
    expect(shownRows(editor)).toEqual([
      { title: "check", detail: "", keys: "C-c C-c" },
      { title: "Save", detail: "Save the buffer.", keys: "C-x C-s" },
    ]);
    await shownList(editor).rows[1]?.run?.();
    expect(editor.current).toBe(notes);
    expect(editor.commandNames).toEqual(["save"]);
  });

  it("lists every command with its category and keys", async () => {
    const editor = await installed();
    editor.globalMap.bind("C-x C-b", "show-buffers");
    await editor.lisp.run("show-commands");
    const rows = shownRows(editor);
    expect(rows.every((row) => row.detail === "Help")).toBe(true);
    expect(rows.find((row) => row.title === "Show buffers")).toEqual({
      title: "Show buffers",
      detail: "Help",
      keys: "C-x C-b",
    });
    expect(rows.find((row) => row.title === "Show list")).toBeUndefined();
  });

  it("describes a function's kind, parameters, doc and origin", async () => {
    const editor = await installed();
    editor.lisp.descriptions.push({
      name: "rename-here",
      kind: "command",
      doc: "Rename the file.",
      parameters: [
        { name: "new-name", kind: "string" },
        { name: "force", kind: "boolean", optional: true },
      ],
      native: false,
      definedAt: { origin: "init.el", start: 0, end: 10 },
    });
    await editor.lisp.run("describe-function", intern("rename-here"));
    const card = shownCard(editor);
    expect([card.title, card.kind]).toEqual(["Rename here", "Command"]);
    expect(card.facts.map(({ name, value }) => [name, value])).toEqual([
      ["Does", "Rename the file."],
      ["Asks", "new-name (string), &optional force (boolean)"],
      ["Keys", "None"],
      ["Defined", "init.el"],
    ]);
    expect(card.actions.map(({ label }) => label)).toEqual(["Run"]);
  });

  it("describes the current mode, its parents and their own bindings", async () => {
    const editor = await installed();
    editor.defineMode({ name: "prog-mode", label: "Code" });
    editor.defineMode({ name: "lisp-mode", label: "Lisp", parent: "prog-mode" });
    editor.modeNamed("prog-mode")!.keymap.bind("C-c c", "compile");
    editor.modeNamed("lisp-mode")!.keymap.bind("C-c e", "eval-buffer");
    editor.show(
      editor.createBuffer({ kind: "text", name: "a.el", mode: "lisp-mode", content: {} }),
    );
    await editor.lisp.run("describe-mode");
    expect(shownRows(editor).map((row) => `${row.title}|${row.detail}|${row.keys ?? ""}`)).toEqual([
      "Lisp|lisp-mode, from prog-mode|",
      "eval-buffer||C-c e",
      "Code|prog-mode|",
      "compile||C-c c",
    ]);
  });

  it("shows the messages newest last with the cursor on the newest", async () => {
    const editor = await installed();
    editor.message("first");
    editor.message("second");
    await editor.lisp.run("show-messages");
    expect(shownRows(editor).map((row) => row.title)).toEqual(["first", "second"]);
    expect(shownList(editor).cursor).toBe(1);
  });

  it("runs a command found in Messages where Messages was called", async () => {
    const editor = await installed();
    editor.defineMode({ name: "text-mode", label: "Text" });
    editor.modeNamed("text-mode")!.keymap.bind("C-x C-s", "save");
    editor.lisp.descriptions.push({
      name: "save",
      kind: "command",
      doc: "",
      parameters: [],
      native: true,
    });
    const notes = editor.createBuffer({ kind: "text", name: "a", mode: "text-mode", content: {} });
    editor.show(notes);
    await editor.lisp.run("show-messages");
    await editor.lisp.run("describe-function", intern("save"));
    const card = shownCard(editor);
    expect(card.facts.find(({ name }) => name === "Keys")?.value).toBe("C-x C-s");
    await card.actions[0]!.run();
    expect(editor.current).toBe(notes);
  });

  describe("a command in Messages", () => {
    const disk = {
      name: "disk-space",
      kind: "command" as const,
      doc: "",
      parameters: [],
      native: false,
      definedAt: { origin: "init.lisp", start: 0, end: 1 },
    };

    beforeEach(() => {
      vi.useFakeTimers({ now: new Date(2027, 0, 2, 9, 5, 7), toFake: ["Date"] });
    });

    afterEach(() => vi.useRealTimers());

    it("has its name as words, its origin, time and start, with its lines under it", async () => {
      const editor = await installed();
      const run = editor.ranLog.started(disk, "button");
      editor.ranLog.sent("shell-run", "df -h");
      editor.ranLog.sent("shell-insert", "ls");
      editor.ranLog.sent("shell-lines", "git branch");
      editor.ranLog.ended(run);
      editor.message("said");
      await editor.lisp.run("show-messages");
      expect(shownRows(editor)).toEqual([
        { title: "Disk space", detail: "init.lisp, 09:05:07", keys: "button" },
        { title: "$ df -h", detail: "shell-run, in a buffer of its own", keys: undefined },
        { title: "$ ls", detail: "shell-insert", keys: undefined },
        { title: "$ git branch", detail: "shell-lines, not shown in the shell", keys: undefined },
        { title: "said", detail: undefined, keys: undefined },
      ]);
    });

    it("counts the runs from one key", async () => {
      const editor = await installed();
      for (let index = 0; index < 3; index++)
        editor.ranLog.ended(editor.ranLog.started(disk, ["C-x", "j"]));
      await editor.lisp.run("show-messages");
      expect(shownRows(editor)).toEqual([
        { title: "Disk space, 3 times", detail: "init.lisp, 09:05:07", keys: "C-x j" },
      ]);
    });

    it("names Run command as the start of what it ran", async () => {
      const editor = createEditor();
      editor.lisp.defineFunction({
        name: "disk-space",
        doc: "",
        parameters: [],
        interactive: true,
        run: () => null,
      });
      await editor.runCommand("run-command", ["disk-space"]);
      expect(messageRows(editor).map(({ title, keys }) => [title, keys])).toEqual([
        ["Run command", "app"],
        ["Disk space", "Run command"],
      ]);
    });

    it("says how it ended when it failed or was quit", async () => {
      const editor = await installed();
      const failures = [
        { kind: "error" as const, text: "disk on fire" },
        { kind: "user-error" as const, text: "Not here" },
        { kind: "quit" as const },
      ];
      for (const failure of failures) {
        const run = editor.ranLog.started(disk, "menu");
        editor.ranLog.failed(run, failure);
        editor.ranLog.ended(run);
      }
      await editor.lisp.run("show-messages");
      expect(shownRows(editor).map(({ detail }) => detail)).toEqual([
        "init.lisp, 09:05:07. Failed: disk on fire",
        "init.lisp, 09:05:07. Failed: Not here",
        "init.lisp, 09:05:07. Quit",
      ]);
    });

    it("opens Describe function on a tap, while the other rows do nothing", async () => {
      const editor = await installed();
      const run = editor.ranLog.started(disk, "button");
      editor.ranLog.sent("shell-run", "df -h");
      editor.ranLog.ended(run);
      editor.message("said");
      await editor.lisp.run("show-messages");
      const [command, line, said] = shownList(editor).rows;
      expect([line?.run, said?.run]).toEqual([undefined, undefined]);
      await command?.run?.();
      expect(editor.commandsRun).toEqual([
        { name: "describe-function", args: [intern("disk-space")], startedBy: "list" },
      ]);
    });
  });

  it("moves, runs, refreshes and quits a list from its mode's commands", async () => {
    const editor = await installed();
    editor.message("first");
    await editor.lisp.run("show-messages");
    await editor.lisp.run("select-previous-row");
    expect(shownList(editor).cursor).toBe(0);
    editor.message("second");
    await editor.lisp.run("refresh-list");
    expect(shownRows(editor).map((row) => row.title)).toEqual(["first", "second"]);
    await editor.lisp.run("select-next-row");
    expect(shownList(editor).cursor).toBe(1);
    await editor.lisp.run("close-list");
    expect(editor.bufferNamed("*Messages*")).toBeUndefined();
  });

  it("shows a state that changes while Buffers is open", async () => {
    const editor = await installed();
    const notes = editor.createBuffer({ kind: "text", name: "notes", mode: "m", content: {} });
    await editor.lisp.run("show-buffers");
    const [row] = shownList(editor).rows;
    expect(row!.fields!.state).toBeUndefined();
    notes.modified = true;
    expect(row!.fields!.state).toBe("not saved");
  });

  it("marks, unmarks and filters from its mode's commands", async () => {
    const editor = await installed();
    for (const name of ["a", "b"])
      editor.createBuffer({ kind: "text", name, mode: "text-mode", content: {} });
    await editor.lisp.run("show-buffers");
    const list = shownList(editor);
    const marked = () => list.markedRows.map(({ title }) => title);
    await editor.lisp.run("mark-row");
    await editor.lisp.run("select-next-row");
    await editor.lisp.run("mark-row");
    expect(marked()).toEqual(["a", "b"]);
    await editor.lisp.run("unmark-row");
    expect(marked()).toEqual(["a"]);
    await editor.lisp.run("unmark-all-rows");
    expect(marked()).toEqual([]);
    expect(list.filterIsAskedFor).toBe(false);
    await editor.lisp.run("filter-list");
    expect(list.filterIsAskedFor).toBe(true);
  });

  it("sorts by the order picked, and turns it round when it is picked again", async () => {
    const editor = createEditor();
    await listsFeature().install(editor);
    for (const name of ["b", "a"])
      editor.createBuffer({ kind: "text", name, mode: "text-mode", content: {} });
    await editor.runCommand("show-buffers");
    const list = editor.current!.content as ListContent;
    const titles = () => list.visibleRows.map(({ title }) => title);

    const sorting = editor.runCommand("sort-list");
    await minibufferOpens(editor);
    expect(editor.minibuffer.active).toMatchObject({
      prompt: "Sort by: ",
      candidates: [
        { value: "Recent", detail: "↑ pick again to turn it round" },
        { value: "Name" },
        { value: "Kind" },
        { value: "Folder" },
        { value: "State" },
      ],
    });
    await answer(editor, "Name");
    await sorting;
    expect(titles()).toEqual(["*Buffers*", "a", "b"]);

    const turning = editor.runCommand("sort-list");
    await answer(editor, "Name");
    await turning;
    expect(titles()).toEqual(["b", "a", "*Buffers*"]);
  });

  it("gives the actions of Buffers the marked buffers, whatever they are named by now", async () => {
    const editor = await installed();
    const shell = editor.createBuffer({ kind: "shell", name: "box 2", mode: "m", content: {} });
    editor.createBuffer({ kind: "text", name: "other", mode: "m", content: {} });
    await editor.lisp.run("show-buffers");
    const list = shownList(editor);
    list.mark(list.rows.find(({ title }) => title === "box 2")!);
    shell.name = "box";
    for (const action of list.actions) await list.runOnMarked(action);
    expect(list.actions.map(({ label }) => label)).toEqual(["About", "Save", "Close"]);
    expect(editor.commandsRun).toEqual([
      { name: "describe-buffer", args: [shell], startedBy: "list" },
      { name: "save-buffers", args: [lispList(shell)], startedBy: "list" },
      { name: "close-buffers", args: [lispList(shell)], startedBy: "list" },
    ]);
  });

  it("shows a list from Lisp rows running commands and functions", async () => {
    const editor = await installed();
    const action = { lispFunction: true as const, name: "my-action" };
    const rows = lispList(
      lispList(
        intern(":title"),
        "Save",
        intern(":detail"),
        "Write it",
        intern(":keys"),
        "C-x C-s",
        intern(":command"),
        intern("save"),
      ),
      lispList(intern(":title"), "Act", intern(":action"), action),
    );
    await editor.lisp.run("show-list", "*Mine*", rows);
    expect(editor.current?.name).toBe("*Mine*");
    expect(shownRows(editor)).toEqual([
      { title: "Save", detail: "Write it", keys: "C-x C-s" },
      { title: "Act", detail: undefined, keys: undefined },
    ]);
    await shownList(editor).rows[0]?.run?.();
    await shownList(editor).rows[1]?.run?.();
    expect(editor.commandsRun).toEqual([{ name: "save", args: [], startedBy: "list" }]);
    expect(editor.lisp.calls.map((call) => call.callee)).toEqual([action]);
  });

  describe("show-list", () => {
    const branches = `
      (show-list "Branches"
        '((:title "main" :changed "2 days ago" :ahead 3)
          (:title "list-view" :changed "1 hour ago" :ahead 0))
        :fields '((:changed "Last commit") (:ahead "Ahead" number))
        :sort :ahead
        :open 'switch-to-branch
        :actions '(("Delete" delete-branches)))`;

    const branchCommands = `
      (defvar opened nil)
      (defvar deleted nil)
      (defcommand switch-to-branch ((branch string "Branch: ")) (setq opened branch))
      (defcommand delete-branches ((branches expression "Branches: ")) (setq deleted branches))`;

    async function listing(source: string, definitions = "") {
      const editor = createEditor();
      await listsFeature().install(editor);
      await evaluate(editor, definitions);
      await evaluate(editor, source);
      return { editor, list: editor.current!.content as ListContent };
    }

    const rowTitled = (list: ListContent, title: string) =>
      list.rows.find((row) => row.title === title)!;

    it("gives a listing its fields, its order, its tap and its action", async () => {
      const { editor, list } = await listing(branches, branchCommands);
      expect(list.fields).toEqual([
        { name: ":changed", label: "Last commit" },
        { name: ":ahead", label: "Ahead", kind: "number" },
      ]);
      expect(list.visibleRows.map(({ title, fields }) => ({ title, ...fields }))).toEqual([
        { title: "list-view", ":changed": "1 hour ago", ":ahead": 0 },
        { title: "main", ":changed": "2 days ago", ":ahead": 3 },
      ]);
      expect(list.sortedBy.label).toBe("Ahead");

      await runRow(editor, rowTitled(list, "main"));
      expect(editor.lisp.variable("opened")).toBe("main");

      list.markEveryVisibleRow();
      expect(list.actions.map(({ label }) => label)).toEqual(["Delete"]);
      await runActionOnMarked(editor, list, list.actions[0]!);
      expect(editor.lisp.variable("deleted")).toEqual(lispList("main", "list-view"));
      expect(editor.ranLog.entries).toMatchObject([
        { command: { name: "switch-to-branch" }, startedBy: "list" },
        { command: { name: "delete-branches" }, startedBy: "list" },
      ]);
    });

    it("shows a list with no options as plain rows in the order given", async () => {
      const { list } = await listing(
        `(show-list "Mine" '((:title "b" :detail "Second" :keys "C-c b") (:title "a" :size 3)))`,
      );
      expect(list.title).toBe("Mine");
      expect(
        list.visibleRows.map(({ title, detail, keys, run }) => ({ title, detail, keys, run })),
      ).toEqual([
        { title: "b", detail: "Second", keys: "C-c b", run: undefined },
        { title: "a", detail: undefined, keys: undefined, run: undefined },
      ]);
      expect(list.fields).toEqual([]);
      expect(list.actions).toEqual([]);
      expect(list.takesMarks).toBe(false);
      expect(list.orders.map(({ label }) => label)).toEqual(["As listed", "Name"]);
      expect(list.sortedBy.label).toBe("As listed");
    });

    it("takes functions that are no commands, named or written in place", async () => {
      const { editor, list } = await listing(
        `(show-list "Mine" '((:title "a") (:title "b"))
           :open (lambda (title) (setq got (list 'open title)))
           :actions '(("Named" note) ("Written" (lambda (titles) (setq got (cons 'written titles))))))`,
        "(defvar got nil) (defun note (titles) (setq got (cons 'named titles)))",
      );
      await runRow(editor, list.rows[1]);
      expect(editor.lisp.variable("got")).toEqual(lispList(intern("open"), "b"));
      list.markEveryVisibleRow();
      await runActionOnMarked(editor, list, list.actions[0]!);
      expect(editor.lisp.variable("got")).toEqual(lispList(intern("named"), "a", "b"));
      await runActionOnMarked(editor, list, list.actions[1]!);
      expect(editor.lisp.variable("got")).toEqual(lispList(intern("written"), "a", "b"));
      expect(editor.messages).toEqual([]);
    });

    it("keeps the command or the action a row brings over the open option", async () => {
      const { editor, list } = await listing(
        `(show-list "Mine"
           (list (list :title "command" :command 'own)
                 (list :title "action" :action (lambda () (setq got 'action)))
                 '(:title "quoted" :action (lambda () (setq got 'quoted)))
                 '(:title "named" :action own)
                 (list :title "neither"))
           :open (lambda (title) (setq got title)))`,
        "(defvar got nil) (defcommand own () (setq got 'command))",
      );
      const got: unknown[] = [];
      for (const row of list.rows) {
        await runRow(editor, row);
        got.push(editor.lisp.variable("got"));
      }
      expect(got).toEqual([
        intern("command"),
        intern("action"),
        intern("quoted"),
        intern("command"),
        "neither",
      ]);
    });

    it("asks a function for its rows again after an action and at a refresh", async () => {
      const { editor, list } = await listing(
        `(show-list "Mine" 'branch-rows
           :open 'ignore
           :actions '(("Delete" (lambda (titles) (setq branches (delete (car titles) branches))))))`,
        `(defvar branches '("a" "b"))
         (defun branch-rows () (mapcar (lambda (name) (list :title name)) branches))`,
      );
      const titles = () => list.rows.map(({ title }) => title);
      list.mark(list.rows[0]!);
      await runActionOnMarked(editor, list, list.actions[0]!);
      expect(titles()).toEqual(["b"]);
      expect(list.markedRows).toEqual([]);
      await evaluate(editor, `(setq branches '("c" "b"))`);
      await editor.runCommand("refresh-list");
      expect(titles()).toEqual(["c", "b"]);
    });

    it("opens no list when the function for its rows fails", async () => {
      const editor = createEditor();
      await listsFeature().install(editor);
      const opening = evaluate(editor, `(show-list "Mine" (lambda () (error "No branches")))`);
      await expect(opening).rejects.toThrow("No branches");
      expect(editor.buffers).toEqual([]);
    });

    it("leaves an open list as it is when opening it again fails", async () => {
      const { editor, list } = await listing(
        `(show-list "Mine" '((:title "a")) :actions '(("Delete" ignore)))`,
      );
      list.mark(list.rows[0]!);
      const reopening = evaluate(editor, `(show-list "Mine" (lambda () (error "No branches")))`);
      await expect(reopening).rejects.toThrow("No branches");
      expect(editor.current?.content).toBe(list);
      expect(list.markedRows.map(({ title }) => title)).toEqual(["a"]);
      expect(list.actions.map(({ label }) => label)).toEqual(["Delete"]);
    });

    it("lets Quit stop a function a tap started", async () => {
      const { editor, list } = await listing(
        `(show-list "Mine" '((:title "a")) :open (lambda (title) (while t)))`,
      );
      const running = runRow(editor, list.rows[0]);
      expect(editor.busy).toBe(true);
      await editor.runCommand("quit");
      await running;
      expect(editor.busy).toBe(false);
      expect(editor.echo).toBe("Quit");
    });

    it("sorts numbers a line printed as numbers and shows t as a value", async () => {
      const { list } = await listing(
        `(show-list "Mine" '((:title "a" :load "1.5" :up t) (:title "b" :load "1.25" :up nil))
           :fields '((:load "Load" number) (:up "Up")) :sort :load)`,
      );
      expect(list.visibleRows.map(({ title, fields }) => ({ title, ...fields }))).toEqual([
        { title: "b", ":load": "1.25", ":up": undefined },
        { title: "a", ":load": "1.5", ":up": "t" },
      ]);
    });

    it("says that the function of an action does not exist", async () => {
      const { editor, list } = await listing(
        `(show-list "Mine" '((:title "a")) :actions '(("Delete" delete-it)))`,
      );
      list.markEveryVisibleRow();
      await runActionOnMarked(editor, list, list.actions[0]!);
      expect(editor.echo).toBe("Symbol's function definition is void: delete-it");
    });

    it.each([
      [":sort :size", "The list has no field :size to sort by"],
      [':fields \'((:size "Size" numbr))', "The kind of a field is number or left out: numbr"],
      [':fields \'((size "Size"))', "Wrong type argument: keywordp, size"],
      [":fields '((:size))", "Wrong type argument: stringp, nil"],
      [":actions '((delete-it))", "Wrong type argument: stringp, delete-it"],
      [':actions \'(("Delete" . delete-it))', "Wrong type argument: functionp, nil"],
      [':open "switch"', 'Wrong type argument: functionp, "switch"'],
      [':action \'(("Delete" delete-it))', "show-list has no option :action"],
      [':fields \'((:owner "Name"))', 'The list can be sorted by one "Name" only'],
      ["'sort :size", "Wrong type argument: keywordp, sort"],
    ])("refuses %s and opens no list", async (options, mistake) => {
      const editor = createEditor();
      await listsFeature().install(editor);
      await expect(
        evaluate(editor, `(show-list "Mine" '((:title "a")) ${options})`),
      ).rejects.toThrow(mistake);
      expect(editor.buffers).toEqual([]);
    });
  });
});

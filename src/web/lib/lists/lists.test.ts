import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEditor } from "../screen/fake-editor.svelte";
import { intern, list as lispList } from "../lisp/values";
import { createEditor } from "../kernel/start";
import { answer, minibufferOpens } from "../kernel/test-support";
import { messageRows } from "./help-rows";
import { listsFeature } from "./index";
import type { ListContent } from "./list-content.svelte";

async function installed() {
  const editor = new FakeEditor();
  await listsFeature().install(editor);
  return editor;
}

function shownList(editor: FakeEditor): ListContent {
  return editor.current?.content as ListContent;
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
    ["describe-function", "*Help*", "Close buffer"],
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
    expect(shownList(editor).title).toBe("rename-here");
    expect(shownRows(editor)).toEqual([
      { title: "command", detail: "Kind", keys: undefined },
      {
        title: "new-name (string), &optional force (boolean)",
        detail: "Parameters",
        keys: undefined,
      },
      { title: "Rename the file.", detail: "Documentation", keys: undefined },
      { title: "init.el", detail: "Defined", keys: undefined },
      { title: "Rename here", detail: "Run it", keys: undefined },
    ]);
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
    const row = shownList(editor).rows.at(-1);
    expect(row).toMatchObject({ detail: "Run it", keys: "C-x C-s" });
    await row?.run?.();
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
        { title: "$ df -h", detail: "shell-run", keys: undefined },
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
    expect(list.actions.map(({ label }) => label)).toEqual(["Save", "Close"]);
    expect(editor.commandsRun).toEqual([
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
});

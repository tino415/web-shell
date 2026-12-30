import { describe, expect, it } from "vitest";
import { FakeEditor } from "../screen/fake-editor.svelte";
import { intern, list } from "../lisp/values";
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
      "list-buffers",
      "describe-bindings",
      "list-commands",
      "describe-function",
      "describe-mode",
      "view-messages",
      "list-refresh",
      "list-quit",
    ]) {
      const native = editor.lisp.natives.get(name);
      expect(native?.interactive, name).toBe(true);
      expect(native?.category, name).toBe("Help");
      expect(native?.label, name).toBeTruthy();
    }
  });

  it("closes a list by a button no other of the row is named like", async () => {
    const editor = await installed();
    expect(editor.lisp.natives.get("list-quit")?.label).toBe("Close");
  });

  it("lists the buffers with mode and path, and shows the tapped one", async () => {
    const editor = await installed();
    editor.defineMode({ name: "text-mode", label: "Text" });
    const notes = editor.createBuffer({
      kind: "text",
      name: "notes.txt",
      mode: "text-mode",
      content: {},
      path: "/w/notes.txt",
    });
    editor.show(notes);
    await editor.lisp.run("list-buffers");
    expect(editor.current?.name).toBe("*Buffers*");
    expect(editor.current?.readOnly).toBe(true);
    expect(shownRows(editor)).toEqual([
      { title: "notes.txt", detail: "Text · /w/notes.txt", keys: undefined },
      { title: "*Buffers*", detail: "list-mode", keys: undefined },
    ]);
    await shownList(editor).rows[0]?.run?.();
    expect(editor.current).toBe(notes);
  });

  it("does not bring back a buffer closed since the list was made", async () => {
    const editor = await installed();
    const notes = editor.createBuffer({ kind: "text", name: "notes.txt", mode: "m", content: {} });
    editor.show(notes);
    await editor.lisp.run("list-buffers");
    const [row] = shownList(editor).rows;
    editor.kill(notes);
    await row?.run?.();
    expect(editor.buffers.map(({ name }) => name)).toEqual(["*Buffers*"]);
    expect(editor.messages).toEqual(["notes.txt is closed"]);
  });

  it.each([
    ["describe-bindings", "*Bindings*", "Kill"],
    ["list-commands", "*Commands*", "kill-buffer"],
    ["describe-mode", "*Mode*", "Kill"],
    ["describe-function", "*Help*", "Kill"],
  ])("runs no row of %s once its buffer is closed", async (command, listName, title) => {
    const editor = await installed();
    editor.defineMode({ name: "text-mode", label: "Text" });
    editor.modeNamed("text-mode")!.keymap.bind("C-x k", "kill-buffer");
    editor.lisp.descriptions.push({
      name: "kill-buffer",
      kind: "command",
      doc: "",
      parameters: [],
      label: "Kill",
      native: true,
    });
    const notes = editor.createBuffer({
      kind: "text",
      name: "notes.txt",
      mode: "text-mode",
      content: {},
    });
    editor.show(notes);
    await editor.lisp.run(command, intern("kill-buffer"));
    const row = shownList(editor).rows.find((shown) => shown.title === title);
    editor.kill(notes);
    await row?.run?.();
    expect(editor.commandNames).toEqual([]);
    expect(editor.messages).toEqual(["notes.txt is closed"]);
    expect(editor.current?.name).toBe(listName);
  });

  it("reuses the list buffer of the same name", async () => {
    const editor = await installed();
    await editor.lisp.run("view-messages");
    await editor.lisp.run("view-messages");
    expect(editor.buffers.filter((buffer) => buffer.name.startsWith("*Messages*"))).toHaveLength(1);
  });

  it("describes the bindings of the buffer it was called from, and runs a tapped one there", async () => {
    const editor = await installed();
    editor.defineMode({ name: "text-mode", label: "Text" });
    editor.modeNamed("text-mode")!.keymap.bind("C-c C-c", "check");
    editor.globalMap.bind("C-x C-s", "save-buffer");
    editor.lisp.descriptions.push({
      name: "save-buffer",
      kind: "command",
      doc: "Save the buffer.\nMore words.",
      parameters: [],
      label: "Save",
      native: true,
    });
    const notes = editor.createBuffer({
      kind: "text",
      name: "notes",
      mode: "text-mode",
      content: {},
    });
    editor.show(notes);
    await editor.lisp.run("describe-bindings");
    expect(shownRows(editor)).toEqual([
      { title: "check", detail: "", keys: "C-c C-c" },
      { title: "Save", detail: "Save the buffer.", keys: "C-x C-s" },
    ]);
    await shownList(editor).rows[1]?.run?.();
    expect(editor.current).toBe(notes);
    expect(editor.commandNames).toEqual(["save-buffer"]);
  });

  it("lists every command with its category and keys", async () => {
    const editor = await installed();
    editor.globalMap.bind("C-x C-b", "list-buffers");
    await editor.lisp.run("list-commands");
    const rows = shownRows(editor);
    expect(rows.every((row) => row.detail === "Help")).toBe(true);
    expect(rows.find((row) => row.title === "list-buffers")).toEqual({
      title: "list-buffers",
      detail: "Help",
      keys: "C-x C-b",
    });
    expect(rows.find((row) => row.title === "show-list")).toBeUndefined();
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
      label: "Rename",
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
      { title: "Rename", detail: "Run it", keys: undefined },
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
    await editor.lisp.run("view-messages");
    expect(shownRows(editor).map((row) => row.title)).toEqual(["first", "second"]);
    expect(shownList(editor).cursor).toBe(1);
  });

  it("moves, runs, refreshes and quits a list from its mode's commands", async () => {
    const editor = await installed();
    editor.message("first");
    await editor.lisp.run("view-messages");
    await editor.lisp.run("list-previous-row");
    expect(shownList(editor).cursor).toBe(0);
    editor.message("second");
    await editor.lisp.run("list-refresh");
    expect(shownRows(editor).map((row) => row.title)).toEqual(["first", "second"]);
    await editor.lisp.run("list-next-row");
    expect(shownList(editor).cursor).toBe(1);
    await editor.lisp.run("list-quit");
    expect(editor.bufferNamed("*Messages*")).toBeUndefined();
  });

  it("shows a list from Lisp rows running commands and functions", async () => {
    const editor = await installed();
    const action = { lispFunction: true as const, name: "my-action" };
    const rows = list(
      list(
        intern(":title"),
        "Save",
        intern(":detail"),
        "Write it",
        intern(":keys"),
        "C-x C-s",
        intern(":command"),
        intern("save-buffer"),
      ),
      list(intern(":title"), "Act", intern(":action"), action),
    );
    await editor.lisp.run("show-list", "*Mine*", rows);
    expect(editor.current?.name).toBe("*Mine*");
    expect(shownRows(editor)).toEqual([
      { title: "Save", detail: "Write it", keys: "C-x C-s" },
      { title: "Act", detail: undefined, keys: undefined },
    ]);
    await shownList(editor).rows[0]?.run?.();
    await shownList(editor).rows[1]?.run?.();
    expect(editor.commandNames).toEqual(["save-buffer"]);
    expect(editor.lisp.calls.map((call) => call.callee)).toEqual([action]);
  });
});

import { describe, expect, it, vi } from "vitest";
import type { BrowsedEntry } from "../../../shared/files";
import { fileNameReader } from "../files/file-name-reader";
import { listsFeature } from "../lists";
import { createFakeMachine } from "../text/fake-machine";
import type { ActiveForm, Editor } from "./contract";
import { createEditor, startEditor } from "./start";
import { answer, editorWithBuffers, evaluate, minibufferOpens, settle } from "./test-support";

async function asking(parameters: string, editor: Editor = createEditor()) {
  const names = [...parameters.matchAll(/\((\S+) /g)].map((match) => match[1]).join(" ");
  await evaluate(
    editor,
    `(defvar got 'not-run) (defcommand resize-pictures (${parameters}) (setq got (list ${names})))`,
  );
  const running = editor.runCommand("resize-pictures");
  await settle();
  return { editor, running, got: () => evaluate(editor, "(prin1-to-string got)") };
}

function formOf(editor: Editor): ActiveForm {
  return editor.minibuffer.form!;
}

function inputsOf(editor: Editor): string[] {
  return formOf(editor).fields.map(({ input }) => input);
}

function named(name: string, kind: BrowsedEntry["kind"] = "file"): BrowsedEntry {
  return { name, kind, isLink: false, size: null, modifiedAt: null };
}

async function press(editor: Editor, key: string): Promise<void> {
  editor.keys.pressFromKeyboard(key);
  await settle();
}

async function type(editor: Editor, text: string): Promise<void> {
  editor.minibuffer.setInput(text);
  await settle();
}

describe("the form of a command's questions", () => {
  it("answers a string, a number and a yes or no in their order", async () => {
    const { editor, running, got } = await asking(
      '(folder string "Folder: ") (width number "Width: ") (keep boolean "Keep? ")',
    );
    expect(formOf(editor)).toEqual({
      title: "Resize pictures",
      fields: [
        { label: "Folder", optional: false, input: "" },
        { label: "Width", optional: false, input: "" },
        {
          label: "Keep?",
          optional: false,
          input: "n",
          buttons: [
            { value: "n", label: "No" },
            { value: "y", label: "Yes" },
          ],
        },
      ],
      inUse: 0,
      folded: false,
      canRun: false,
    });
    await type(editor, "trip");
    await press(editor, "RET");
    await type(editor, "1200");
    editor.minibuffer.pressButton(2, "y");
    expect(formOf(editor)).toMatchObject({ inUse: 1, canRun: true });
    editor.minibuffer.run();
    await running;
    expect(await got()).toBe('("trip" 1200 t)');
    expect(editor.minibuffer.form).toBeUndefined();
    expect(editor.minibuffer.active).toBeUndefined();
  });

  it("says a wrong number under its field, keeps the others and runs once it is right", async () => {
    const { editor, running, got } = await asking(
      '(folder string "Folder: ") (width number "Width: ")',
    );
    await type(editor, "trip");
    await press(editor, "RET");
    await type(editor, "12a");
    await press(editor, "RET");
    expect(formOf(editor).fields[1]?.wrong).toBe("Not a number: 12a");
    expect(inputsOf(editor)).toEqual(["trip", "12a"]);
    expect(formOf(editor).canRun).toBe(false);
    await type(editor, "12");
    expect(formOf(editor).fields[1]?.wrong).toBeUndefined();
    expect(formOf(editor).canRun).toBe(true);
    await press(editor, "RET");
    await running;
    expect(await got()).toBe('("trip" 12)');
  });

  it("is not used for one question, nor for a command that asks for a key", async () => {
    const one = await asking('(folder string "Folder: ")');
    expect(one.editor.minibuffer.form).toBeUndefined();
    await answer(one.editor, "trip");
    await one.running;
    expect(await one.got()).toBe('("trip")');

    const withAKey = await asking('(folder string "Folder: ") (which key "Key: ")');
    expect(withAKey.editor.minibuffer.form).toBeUndefined();
    await answer(withAKey.editor, "trip");
    await settle();
    await press(withAKey.editor, "C-q");
    await withAKey.running;
    expect(await withAKey.got()).toBe('("trip" "C-q")');
  });

  it("gives nil in the place of a question without a prompt", async () => {
    const editor = createEditor();
    const run = vi.fn();
    editor.lisp.defineFunction({
      name: "native-command",
      doc: "",
      interactive: true,
      parameters: [
        { name: "first", kind: "string" },
        { name: "silent", kind: "string", optional: true },
        { name: "last", kind: "string", prompt: "Last: ", optional: true },
        { name: "others", kind: "string", rest: true },
      ],
      run,
    });
    const running = editor.runCommand("native-command");
    await answer(editor, "a");
    expect(formOf(editor).fields.map(({ label }) => label)).toEqual(["First", "Last"]);
    await answer(editor, "b");
    await running;
    expect(run).toHaveBeenCalledWith("a", null, "b");
  });

  it("leaves nil in the place of an optional field left empty", async () => {
    const { editor, running, got } = await asking(
      '(a string "A: ") &optional (b number "B: ") (c string "C: ")',
    );
    await type(editor, "first");
    await press(editor, "RET");
    await press(editor, "RET");
    await type(editor, "last");
    await press(editor, "RET");
    await running;
    expect(await got()).toBe('("first" nil "last")');
  });

  it("goes to the first field without an answer when it is run too early", async () => {
    const { editor } = await asking('(a string "A: ") (b string "B: ")');
    editor.minibuffer.useField(1);
    await type(editor, "b");
    editor.minibuffer.run();
    expect(formOf(editor)).toMatchObject({ inUse: 0, canRun: false });
    expect(formOf(editor).fields[0]?.wrong).toBeUndefined();
    expect(editor.echo).toBe("A needs an answer");
  });

  it("starts an optional folder empty, and a needed one where the buffer is", async () => {
    const { editor, running, got } = await asking(
      '(from directory "From: ") &optional (into directory "Into: ")',
    );
    expect(inputsOf(editor)).toEqual(["~/", ""]);
    editor.minibuffer.run();
    await running;
    expect(await got()).toBe('("~/" nil)');
  });
});

describe("the keys of a form", () => {
  it("Enter moves to the next field and leaves the list below alone", async () => {
    const editor = await startEditor({}, [listsFeature()]);
    await editor.runCommand("show-commands");
    const list = editor.current;
    const ranBefore = editor.ranLog.entries.length;
    const { running } = await asking('(a string "A: ") (b string "B: ")', editor);
    const ranWithTheForm = editor.ranLog.entries.length;
    await type(editor, "first");
    await press(editor, "RET");
    expect(formOf(editor).inUse).toBe(1);
    expect(editor.current).toBe(list);
    expect(ranWithTheForm).toBe(ranBefore + 1);
    expect(editor.ranLog.entries).toHaveLength(ranWithTheForm);
    await press(editor, "C-g");
    await running;
  });

  it("Tab completes the name of a file", async () => {
    const editor = createEditor();
    const fake = createFakeMachine();
    fake.answer("/api/machine", () => ({ home: "/home/user", user: "user", host: "box" }));
    fake.answer("/api/files/list", () => ({
      path: "/home/user",
      entries: [named("notes.txt"), named("src", "directory")],
    }));
    editor.registerQuestion(
      "file",
      fileNameReader(fake.machine, () => "/home/user"),
    );
    await asking('(target file "File: ") (title string "Title: ")', editor);
    editor.minibuffer.setInput("~/no");
    await vi.waitFor(() =>
      expect(editor.minibuffer.active?.candidates).toEqual([
        { value: "~/notes.txt", label: "notes.txt" },
      ]),
    );
    await press(editor, "TAB");
    expect(inputsOf(editor)[0]).toBe("~/notes.txt");
    expect(formOf(editor).inUse).toBe(0);
    await vi.waitFor(() => expect(editor.minibuffer.active?.candidates).toHaveLength(1));
    await press(editor, "TAB");
    expect(formOf(editor).inUse).toBe(1);
  });

  it("Control-G drops the form and the command", async () => {
    const { editor, running, got } = await asking('(a string "A: ") (b string "B: ")');
    await press(editor, "C-g");
    await running;
    expect(editor.minibuffer.form).toBeUndefined();
    expect(editor.minibuffer.active).toBeUndefined();
    expect(editor.echo).toBe("Quit");
    expect(await got()).toBe("not-run");
  });

  it("Tab goes on from a field of text, and Shift-Tab goes back to its text", async () => {
    const { editor } = await asking('(a string "A: ") (b string "B: ")');
    await type(editor, "first");
    await press(editor, "TAB");
    expect(formOf(editor).inUse).toBe(1);
    await press(editor, "S-TAB");
    expect(formOf(editor).inUse).toBe(0);
    expect(editor.minibuffer.active?.input).toBe("first");
  });

  it("the arrows move through the buttons, and Enter runs from them", async () => {
    const { editor, running, got } = await asking(
      '(a string "A: ") (files choice "Files: " "all" "ts" "css")',
    );
    await type(editor, "x");
    await press(editor, "RET");
    expect(inputsOf(editor)).toEqual(["x", ""]);
    expect(formOf(editor).canRun).toBe(false);
    await press(editor, "<down>");
    await press(editor, "<down>");
    expect(inputsOf(editor)).toEqual(["x", "ts"]);
    await press(editor, "<up>");
    expect(inputsOf(editor)).toEqual(["x", "all"]);
    await press(editor, "<down>");
    await press(editor, "RET");
    await running;
    expect(await got()).toBe('("x" "ts")');
  });
});

describe("the names of a form", () => {
  it("takes the listed name a later field starts with, never used", async () => {
    const editor = createEditor();
    const notes = [{ value: "notes" }];
    editor.registerQuestion("buffer", () => ({
      request: {
        prompt: "Buffer: ",
        initial: "notes",
        completion: () => notes,
        requireMatch: true,
      },
      valueOf: (text) => text,
    }));
    const { running, got } = await asking(
      '(title string "Title: ") (into buffer "Into: ")',
      editor,
    );
    await type(editor, "x");
    editor.minibuffer.run();
    await running;
    expect(await got()).toBe('("x" "notes")');
  });

  it("gives each of two alike parameters its own answer", async () => {
    const editor = createEditor();
    const run = vi.fn();
    const text = { name: "text", kind: "string" } as const;
    const parameters = [text, text];
    editor.lisp.defineFunction({ name: "join", doc: "", interactive: true, parameters, run });
    const running = editor.runCommand("join");
    await answer(editor, "a");
    await answer(editor, "b");
    await running;
    expect(run).toHaveBeenCalledWith("a", "b");
  });

  it("says No match for a name that is not listed and does not run", async () => {
    const { editor } = editorWithBuffers("notes", "plan");
    const { got } = await asking('(title string "Title: ") (target buffer "Buffer: ")', editor);
    await type(editor, "x");
    await press(editor, "RET");
    await type(editor, "zz");
    editor.minibuffer.run();
    expect(formOf(editor).fields[1]?.wrong).toBe("No match");
    expect(formOf(editor).inUse).toBe(1);
    expect(await got()).toBe("not-run");
  });

  it("fills the field with a tapped name and moves on, and stays in the last one", async () => {
    const { editor } = editorWithBuffers("notes", "plan");
    const { running, got } = await asking('(from buffer "From: ") (into buffer "Into: ")', editor);
    editor.minibuffer.pick({ value: "plan" });
    expect(inputsOf(editor)).toEqual(["plan", ""]);
    expect(formOf(editor).inUse).toBe(1);
    editor.minibuffer.pick({ value: "notes" });
    expect(inputsOf(editor)).toEqual(["plan", "notes"]);
    expect(formOf(editor).inUse).toBe(1);
    editor.minibuffer.run();
    await running;
    expect(await got()).toBe('("plan" "notes")');
  });

  it("takes the first listed name for the start of one, and none for an empty field", async () => {
    const { editor } = editorWithBuffers("notes", "plan");
    await asking('(from buffer "From: ") (into buffer "Into: ")', editor);
    await type(editor, "pl");
    await press(editor, "RET");
    editor.minibuffer.useField(0);
    expect(inputsOf(editor)).toEqual(["plan", ""]);
  });

  it("takes the name the arrows chose", async () => {
    const { editor } = editorWithBuffers("notes", "plan");
    await asking('(from buffer "From: ") (into buffer "Into: ")', editor);
    await press(editor, "<up>");
    await press(editor, "RET");
    expect(formOf(editor)).toMatchObject({ inUse: 1 });
    expect(inputsOf(editor)).toEqual(["plan", ""]);
  });

  it("stays in its field with a folder that goes on", async () => {
    const { editor } = await asking('(a string "A: ") (b string "B: ")');
    editor.minibuffer.pick({ value: "~/src/", continues: true });
    expect(formOf(editor).inUse).toBe(0);
    expect(inputsOf(editor)).toEqual(["~/src/", ""]);
  });
});

describe("the buttons of a form", () => {
  it("are the choices up to four, and names to pick beyond", async () => {
    const { editor } = await asking(
      '(few choice "Few: " "a" "b" "c" "d") (many choice "Many: " "a" "b" "c" "d" "e")',
    );
    expect(formOf(editor).fields[0]?.buttons).toHaveLength(4);
    expect(formOf(editor).fields[1]?.buttons).toBeUndefined();
    editor.minibuffer.useField(1);
    expect(editor.minibuffer.active?.candidates).toHaveLength(5);
  });

  it("let go of an optional choice at a second press, and keep a needed one", async () => {
    const { editor } = await asking(
      '(needed choice "Needed: " "a" "b") &optional (free choice "Free: " "a" "b")',
    );
    for (const index of [0, 1, 0, 1]) editor.minibuffer.pressButton(index, "b");
    expect(inputsOf(editor)).toEqual(["b", ""]);
  });
});

describe("a form of more than four fields", () => {
  const twoNeededThreeOptional =
    '(a string "A: ") (b string "B: ") &optional (c string "C: ") (d directory "D: ") (e string "E: ")';

  it("folds its optional ones and runs without them", async () => {
    const { editor, running, got } = await asking(twoNeededThreeOptional);
    expect(formOf(editor).folded).toBe(true);
    await type(editor, "1");
    await press(editor, "RET");
    await type(editor, "2");
    await press(editor, "RET");
    await running;
    expect(await got()).toBe('("1" "2" nil nil nil)');
  });

  it("goes on to them once it is unfolded", async () => {
    const { editor } = await asking(twoNeededThreeOptional);
    await type(editor, "1");
    await press(editor, "RET");
    editor.minibuffer.unfold();
    expect(formOf(editor).folded).toBe(false);
    await press(editor, "RET");
    expect(formOf(editor).inUse).toBe(2);
  });

  it("opens them for Tab in the last of the others", async () => {
    const { editor } = await asking(twoNeededThreeOptional);
    await press(editor, "TAB");
    expect(formOf(editor)).toMatchObject({ folded: true, inUse: 1 });
    await press(editor, "TAB");
    expect(formOf(editor)).toMatchObject({ folded: false, inUse: 2 });
  });

  it("shows them all when every one is optional", async () => {
    const { editor } = await asking(
      '&optional (a string "A: ") (b string "B: ") (c string "C: ") (d string "D: ") (e string "E: ")',
    );
    expect(formOf(editor)).toMatchObject({ folded: false, inUse: 0, canRun: true });
  });
});

describe("read-form", () => {
  it("gives the answers back by name", async () => {
    const editor = createEditor();
    const title = evaluate(
      editor,
      `(let ((answers (read-form "New note"
                        '((title string "Title: ")
                          (folder directory "In folder: ")))))
         (plist-get answers :title))`,
    );
    await minibufferOpens(editor);
    expect(formOf(editor)).toMatchObject({
      title: "New note",
      fields: [{ label: "Title" }, { label: "In folder", input: "~/" }],
    });
    await type(editor, "Groceries");
    editor.minibuffer.run();
    expect(await title).toBe("Groceries");
  });

  it("refuses a question for a key and a rest of questions", async () => {
    const editor = createEditor();
    await expect(
      evaluate(editor, `(read-form "Bind" '((name string) (which key "Key: ")))`),
    ).rejects.toThrow("A form cannot ask for a key: which");
    await expect(
      evaluate(editor, `(read-form "Call" '((name string) &rest (args string)))`),
    ).rejects.toThrow("A form cannot ask for the rest: args");
    expect(editor.minibuffer.form).toBeUndefined();
  });

  it("asks nothing for no questions", async () => {
    const editor = createEditor();
    expect(await evaluate(editor, `(read-form "Nothing" '())`)).toBeNull();
  });
});

it("one sheet at a time holds for a form", async () => {
  const { editor } = await asking('(a string "A: ") (b string "B: ")');
  await expect(editor.minibuffer.read({ prompt: "Name: " })).rejects.toThrow(
    "Command attempted to use minibuffer while in minibuffer",
  );
  await expect(editor.readForm("Other", [{ name: "a", kind: "string" }])).rejects.toThrow(
    "Command attempted to use minibuffer while in minibuffer",
  );
  expect(formOf(editor).title).toBe("Resize pictures");
});

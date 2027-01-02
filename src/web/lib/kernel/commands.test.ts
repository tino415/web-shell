import { describe, expect, it } from "vitest";
import { LispError } from "../lisp/contract";
import { intern, type LispValue } from "../lisp/values";
import type { Editor } from "./contract";
import { createEditor } from "./start";
import {
  answer,
  editorWithBuffers,
  evaluate,
  minibufferOpens,
  MemorySession,
  settle,
} from "./test-support";

async function defineRecorder(editor: Editor, parameters: string): Promise<void> {
  await evaluate(
    editor,
    `(defvar got nil) (defcommand record (${parameters}) (setq got (list ${parameterNames(parameters)})))`,
  );
}

function parameterNames(parameters: string): string {
  return [...parameters.matchAll(/\((\S+) /g)].map((match) => match[1]).join(" ");
}

async function got(editor: Editor): Promise<unknown> {
  return evaluate(editor, "got");
}

describe("runCommand", () => {
  it("clears the last message as it starts, and keeps one a command inside it follows", async () => {
    const editor = createEditor();
    await evaluate(editor, "(defcommand quiet () 1)");
    await evaluate(editor, '(defcommand loud () (message "heard") (call-interactively \'quiet))');
    editor.message("Missing )");
    await editor.runCommand("quiet");
    expect(editor.echo).toBe("");
    await editor.runCommand("loud");
    expect(editor.echo).toBe("heard");
  });

  it("says so when the name is not a command", async () => {
    const editor = createEditor();
    await evaluate(editor, "(defun plain () 1)");
    await editor.runCommand("plain");
    expect(editor.echo).toBe("plain is not a command");
    await editor.runCommand("missing");
    expect(editor.echo).toBe("missing is not a command");
  });

  it("calls the command with the arguments given", async () => {
    const editor = createEditor();
    await defineRecorder(editor, "(a string) (b number)");
    await editor.runCommand("record", ["x", 2]);
    expect(await evaluate(editor, '(equal got \'("x" 2))')).toBe(true);
  });

  it("sets this-command and last-command", async () => {
    const editor = createEditor();
    await evaluate(
      editor,
      "(defcommand first () nil) (defcommand second () (list this-command last-command))",
    );
    await editor.runCommand("first");
    await editor.runCommand("second");
    expect(editor.lisp.variable("this-command")).toBe(intern("second"));
    expect(editor.lisp.variable("last-command")).toBe(intern("first"));
  });

  it("saves the session after a command", async () => {
    const session = new MemorySession();
    const editor = createEditor({ session });
    await evaluate(editor, "(defcommand nothing () nil)");
    await editor.runCommand("nothing");
    expect(session.saves).toBe(1);
  });
});

describe("reading the parameters of a command", () => {
  it.each([
    ["string", "hello", "hello"],
    ["expression", "(+ 1 2)", "(+ 1 2)"],
    ["number", " 42 ", 42],
    ["file", "/etc/hosts", "/etc/hosts"],
    ["directory", "/etc", "/etc"],
  ])("reads a %s as text", async (kind, typed, expected) => {
    const editor = createEditor();
    await defineRecorder(editor, `(value ${kind})`);
    const running = editor.runCommand("record");
    await answer(editor, typed);
    await running;
    expect(await got(editor)).toMatchObject({ car: expected });
  });

  it("raises a user-error on a number that is not one", async () => {
    const editor = createEditor();
    await defineRecorder(editor, "(count number)");
    const running = editor.runCommand("record");
    await answer(editor, "many");
    await running;
    expect(editor.echo).toBe("Not a number: many");
    expect(editor.messages).toEqual([]);
  });

  it("starts a file and a directory from the current buffer's folder and a slash", async () => {
    const { editor } = editorWithBuffers("a");
    editor.current!.directory = "/home/me";
    await defineRecorder(editor, "(target file)");
    const running = editor.runCommand("record");
    await minibufferOpens(editor);
    expect(editor.minibuffer.active).toMatchObject({ prompt: "Target: ", input: "/home/me/" });
    editor.minibuffer.accept();
    await running;
  });

  it("asks a boolean as y-or-n-p and asks again on another answer", async () => {
    const editor = createEditor();
    await defineRecorder(editor, '(sure boolean "Sure? ")');
    const running = editor.runCommand("record");
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.prompt).toBe("Sure? (y or n) ");
    expect(editor.minibuffer.active?.candidates.map((candidate) => candidate.value)).toEqual([
      "y",
      "n",
    ]);
    editor.minibuffer.setInput("maybe");
    editor.minibuffer.accept();
    await settle();
    expect(editor.minibuffer.active?.prompt).toBe("Please answer y or n. Sure? (y or n) ");
    editor.minibuffer.pick({ value: "y" });
    await running;
    expect(await evaluate(editor, "(car got)")).toBe(true);
  });

  it("completes a buffer over the names, the current one last, and returns the name", async () => {
    const { editor } = editorWithBuffers("a", "b", "c");
    await defineRecorder(editor, "(target buffer)");
    const running = editor.runCommand("record");
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.candidates.map((candidate) => candidate.value)).toEqual([
      "b",
      "c",
      "a",
    ]);
    editor.minibuffer.setInput("zz");
    editor.minibuffer.accept();
    expect(editor.echo).toBe("No match");
    expect(editor.minibuffer.active).toBeDefined();
    editor.minibuffer.setInput("c");
    editor.minibuffer.accept();
    await running;
    expect(await evaluate(editor, "(car got)")).toBe("c");
  });

  it("completes a command with its words and keys and returns a symbol", async () => {
    const editor = createEditor();
    editor.globalMap.bind("C-x b", "switch-to-buffer");
    await defineRecorder(editor, "(name command)");
    const running = editor.runCommand("record");
    await minibufferOpens(editor);
    editor.minibuffer.setInput("switch-to-b");
    expect(editor.minibuffer.active?.candidates).toEqual([
      { value: "Switch to buffer", detail: "C-x b" },
    ]);
    editor.minibuffer.accept();
    await running;
    expect(await evaluate(editor, "(car got)")).toBe(intern("switch-to-buffer"));
  });

  it("completes a function and a variable over the Lisp's descriptions", async () => {
    const editor = createEditor();
    await evaluate(editor, "(defun my-helper () 1) (defvar my-setting 3)");
    await defineRecorder(editor, "(f function) (v variable)");
    const running = editor.runCommand("record");
    await minibufferOpens(editor);
    editor.minibuffer.setInput("my-help");
    expect(editor.minibuffer.active?.candidates.map((candidate) => candidate.value)).toEqual([
      "my-helper",
    ]);
    editor.minibuffer.accept();
    expect(editor.minibuffer.form?.inUse).toBe(1);
    await answer(editor, "my-setting");
    await running;
    expect(await evaluate(editor, "(equal got '(my-helper my-setting))")).toBe(true);
  });

  it("completes a choice over its choices and requires one of them", async () => {
    const editor = createEditor();
    await defineRecorder(editor, '(style choice "Style: " "short" "long")');
    const running = editor.runCommand("record");
    await minibufferOpens(editor);
    editor.minibuffer.setInput("lo");
    editor.minibuffer.accept();
    await running;
    expect(await evaluate(editor, "(car got)")).toBe("long");
  });

  it("reads a key until the sequence runs a command and returns its description", async () => {
    const editor = createEditor();
    editor.globalMap.bind("C-x C-s", "save");
    await defineRecorder(editor, "(which key)");
    const running = editor.runCommand("record");
    await settle();
    expect(editor.echo).toBe("Which: ");
    editor.keys.pressFromKeyboard("C-x");
    await settle();
    expect(editor.echo).toBe("Which: C-x");
    editor.keys.pressFromKeyboard("C-s");
    await running;
    expect(await evaluate(editor, "(car got)")).toBe("C-x C-s");
  });

  it("stops reading a key at an unbound one", async () => {
    const editor = createEditor();
    await defineRecorder(editor, "(which key)");
    const running = editor.runCommand("record");
    await settle();
    editor.keys.pressFromKeyboard("C-q");
    await running;
    expect(await evaluate(editor, "(car got)")).toBe("C-q");
  });

  it("reads an optional parameter with a prompt, empty input being nil, and skips the rest", async () => {
    const editor = createEditor();
    await defineRecorder(editor, "(a string) &optional (b string)");
    const running = editor.runCommand("record");
    await answer(editor, "x");
    expect(editor.minibuffer.form?.fields[1]).toMatchObject({ label: "B", optional: true });
    await answer(editor, "");
    await running;
    expect(await evaluate(editor, '(equal got \'("x" nil))')).toBe(true);
  });

  it("passes nil for an optional parameter without a prompt", async () => {
    const editor = createEditor();
    let received: LispValue[] = [];
    editor.lisp.defineFunction({
      name: "native-command",
      doc: "Record.",
      parameters: [{ name: "a", kind: "string", optional: true }],
      interactive: true,
      run: (...args) => {
        received = args;
      },
    });
    await editor.runCommand("native-command");
    expect(received).toEqual([null]);
  });

  it("makes a prompt from the parameter's name", async () => {
    const editor = createEditor();
    editor.lisp.defineFunction({
      name: "native-command",
      doc: "Record.",
      parameters: [{ name: "new-name", kind: "string" }],
      interactive: true,
      run: () => {},
    });
    const running = editor.runCommand("native-command");
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.prompt).toBe("New name: ");
    editor.minibuffer.accept();
    await running;
  });

  it("asks a registered question for its kind", async () => {
    const editor = createEditor();
    editor.registerQuestion("file", ({ name }) => ({
      request: { prompt: `Pick ${name}: ` },
      valueOf: (text) => `${text} for ${name}`,
    }));
    await defineRecorder(editor, "(target file)");
    const running = editor.runCommand("record");
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.prompt).toBe("Pick target: ");
    await answer(editor, "picked");
    await running;
    expect(await evaluate(editor, "(car got)")).toBe("picked for target");
  });
});

describe("busy and overlapping commands", () => {
  it("is busy while any command runs, and commands may overlap", async () => {
    const editor = createEditor();
    const releases: (() => void)[] = [];
    editor.lisp.defineFunction({
      name: "wait-for-server",
      doc: "Wait.",
      parameters: [],
      interactive: true,
      run: () => new Promise<void>((resolve) => releases.push(resolve)),
    });
    const first = editor.runCommand("wait-for-server");
    const second = editor.runCommand("wait-for-server");
    await settle();
    expect(editor.busy).toBe(true);
    expect(releases).toHaveLength(2);
    releases[0]!();
    await first;
    expect(editor.busy).toBe(true);
    releases[1]!();
    await second;
    expect(editor.busy).toBe(false);
  });
});

describe("failures of a command", () => {
  async function failWith(editor: Editor, error: unknown): Promise<void> {
    editor.lisp.defineFunction({
      name: "failing",
      doc: "Fail.",
      parameters: [],
      interactive: true,
      run: () => {
        throw error;
      },
    });
    await editor.runCommand("failing");
  }

  it("says Quit on a quit", async () => {
    const editor = createEditor();
    await failWith(editor, new LispError("quit", "Quit"));
    expect(editor.echo).toBe("Quit");
    expect(editor.messages).toEqual([]);
  });

  it("says the message of a user-error without keeping it", async () => {
    const editor = createEditor();
    await evaluate(editor, '(defcommand failing () (user-error "Nothing to undo"))');
    await editor.runCommand("failing");
    expect(editor.echo).toBe("Nothing to undo");
    expect(editor.messages).toEqual([]);
  });

  it("says and keeps the message of any other error", async () => {
    const editor = createEditor();
    await failWith(editor, new Error("disk on fire"));
    expect(editor.echo).toBe("disk on fire");
    expect(editor.messages).toEqual(["disk on fire"]);
    expect(editor.busy).toBe(false);
  });

  it("reports a quit of the minibuffer while reading a parameter", async () => {
    const editor = createEditor();
    await defineRecorder(editor, "(a string)");
    const running = editor.runCommand("record");
    await minibufferOpens(editor);
    editor.minibuffer.quit();
    await running;
    expect(editor.echo).toBe("Quit");
  });
});

describe("call-interactively", () => {
  it("reads the arguments and calls the command from Lisp", async () => {
    const editor = createEditor();
    await defineRecorder(editor, "(a string)");
    await evaluate(editor, "(defcommand outer () (call-interactively 'record))");
    const running = editor.runCommand("outer");
    await answer(editor, "typed");
    await running;
    expect(await evaluate(editor, "(car got)")).toBe("typed");
  });
});

describe("close-buffer of a modified buffer", () => {
  it("asks first and kills only on yes", async () => {
    const { editor } = editorWithBuffers("a", "b");
    editor.current!.modified = true;
    const refused = editor.runCommand("close-buffer");
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.prompt).toBe("Buffer a modified; kill anyway? (y or n) ");
    editor.minibuffer.pick({ value: "n" });
    await refused;
    expect(editor.current?.name).toBe("a");
    const accepted = editor.runCommand("close-buffer");
    await answer(editor, "y");
    await accepted;
    expect(editor.current?.name).toBe("b");
  });
});

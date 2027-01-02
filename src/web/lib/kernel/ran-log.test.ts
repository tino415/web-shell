import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "./contract";
import type { RanCommand } from "./ran-log";
import { createEditor } from "./start";
import { answer, evaluate, minibufferOpens, settle } from "./test-support";

let editor: Editor;

beforeEach(async () => {
  editor = createEditor();
  await evaluate(
    editor,
    `(defcommand quiet () nil)
     (defcommand other () nil)
     (defcommand breaks () (error "disk on fire"))
     (defcommand refuses () (user-error "Not here"))
     (defcommand asks ((name string "Name: ")) nil)`,
  );
});

afterEach(() => vi.useRealTimers());

function ran(): RanCommand[] {
  return editor.ranLog.entries.filter((entry) => entry.kind === "ran");
}

function wordsOfTheLog(): string[] {
  return editor.ranLog.entries.flatMap((entry) => {
    if (entry.kind === "said") return [entry.text];
    if (entry.kind === "sent") return [`$ ${entry.line}`];
    const name = `${entry.command.name} ${entry.times}`;
    return [name, ...entry.lines.map(({ line }) => `$ ${line}`)];
  });
}

describe("what the app said", () => {
  it("stands between the command before it and the command after it", async () => {
    await editor.runCommand("quiet");
    editor.message("Wrote notes.txt");
    await editor.runCommand("other");
    expect(wordsOfTheLog()).toEqual(["quiet 1", "Wrote notes.txt", "other 1"]);
  });

  it("is kept to the last 500 lines", () => {
    for (let index = 0; index < 501; index++) editor.message(`line ${index}`);
    expect(editor.ranLog.entries).toHaveLength(500);
    expect(wordsOfTheLog()[0]).toBe("line 1");
  });

  it("loses no line to the commands that ran", async () => {
    editor.message("first");
    for (let index = 0; index < 501; index++)
      await editor.runCommand(index % 2 === 0 ? "quiet" : "other");
    expect(wordsOfTheLog()[0]).toBe("first");
    expect(editor.messages).toEqual(["first"]);
  });
});

describe("what started a command", () => {
  it("is the keys as the Keys list writes them", async () => {
    editor.globalMap.bind("C-c b", "quiet");
    editor.globalMap.bind("M-q", "other");
    for (const stroke of ["C-c", "b", "ESC", "q"]) editor.keys.pressFromButton(stroke);
    await settle();
    expect(ran().map(({ startedBy }) => startedBy)).toEqual(["C-c b", "M-q"]);
  });

  it("is the key of a button that stands for one, and else the button", async () => {
    editor.globalMap.bind("C-c", "quiet");
    editor.pressTouchButton({ label: "C-c", keys: "", entry: { key: "C-c" } });
    editor.pressTouchButton({ label: "Other", keys: "", entry: { command: "other" } });
    await settle();
    expect(ran().map(({ startedBy }) => startedBy)).toEqual(["C-c", "button"]);
  });

  it("is Command when Run a command ran it, and the app when nothing is named", async () => {
    await editor.runCommand("execute-extended-command", ["quiet"]);
    expect(ran().map(({ command, startedBy }) => [command.name, startedBy])).toEqual([
      ["execute-extended-command", "app"],
      ["quiet", "Command"],
    ]);
  });
});

describe("a key pressed inside a prompt", () => {
  it("gets no row", async () => {
    const running = editor.runCommand("asks");
    await minibufferOpens(editor);
    editor.minibuffer.setInput("me");
    editor.keys.pressFromKeyboard("RET");
    await running;
    expect(wordsOfTheLog()).toEqual(["asks 1"]);
  });

  it("gets none from the Quit button either, while another command does", async () => {
    await evaluate(editor, "(setq touch-row '(keyboard-quit other))");
    const [quit, other] = editor.touchRow;
    const running = editor.runCommand("asks");
    await minibufferOpens(editor);
    editor.pressTouchButton(other!);
    await settle();
    editor.pressTouchButton(quit!);
    await running;
    editor.pressTouchButton(quit!);
    await settle();
    expect(wordsOfTheLog()).toEqual(["asks 1", "other 1", "keyboard-quit 1"]);
  });
});

describe("a command that runs again at once", () => {
  it("is one row with a count and the time of the last run", async () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 2, 10, 0, 0), toFake: ["Date"] });
    for (let second = 0; second < 3; second++) {
      vi.setSystemTime(new Date(2027, 0, 2, 10, 0, second));
      await editor.runCommand("quiet");
    }
    expect(ran()).toHaveLength(1);
    expect(ran()[0]).toMatchObject({ times: 3, at: new Date(2027, 0, 2, 10, 0, 2) });
  });

  it("gets a row of its own from another start, or after something else", async () => {
    await editor.runCommand("quiet");
    await editor.runCommand("quiet", undefined, "button");
    editor.message("said");
    await editor.runCommand("quiet", undefined, "button");
    expect(wordsOfTheLog()).toEqual(["quiet 1", "quiet 1", "said", "quiet 1"]);
  });

  it("gets a row of its own when it sends a line, before what it said", async () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 2, 10, 0, 0), toFake: ["Date"] });
    let line: string | undefined;
    defineSender(() => line);
    await editor.runCommand("sends");
    vi.setSystemTime(new Date(2027, 0, 2, 10, 0, 5));
    line = "df -h";
    await editor.runCommand("sends");
    await editor.runCommand("sends");
    expect(wordsOfTheLog()).toEqual([
      "sends 1",
      "sends 1",
      "$ df -h",
      "said",
      "sends 1",
      "$ df -h",
      "said",
    ]);
    expect(ran()[0]!.at).toEqual(new Date(2027, 0, 2, 10, 0, 0));
    expect(ran()[1]!.at).toEqual(new Date(2027, 0, 2, 10, 0, 5));
  });

  it("gets a row of its own when it fails", async () => {
    await editor.runCommand("breaks");
    await editor.runCommand("breaks");
    expect(wordsOfTheLog()).toEqual(["breaks 1", "disk on fire", "breaks 1", "disk on fire"]);
  });

  it("is not counted to a run that has not ended", async () => {
    const running = editor.runCommand("asks");
    void editor.runCommand("asks", ["you"]);
    await answer(editor, "me");
    await running;
    expect(wordsOfTheLog()).toEqual(["asks 1", "asks 1"]);
  });

  function defineSender(lineToSend: () => string | undefined): void {
    editor.lisp.defineFunction({
      name: "sends",
      doc: "",
      parameters: [],
      interactive: true,
      run: () => {
        const line = lineToSend();
        if (line === undefined) return;
        editor.message("said");
        editor.ranLog.sent("shell-run", line);
      },
    });
  }
});

describe("a command that did not end well", () => {
  it.each([
    ["breaks", "disk on fire"],
    ["refuses", "Not here"],
  ])("%s keeps the sentence of the echo area", async (name, text) => {
    await editor.runCommand(name);
    expect(editor.echo).toBe(text);
    expect(ran()[0]!.failure).toMatchObject({ text });
  });

  it("says when it was quit", async () => {
    const running = editor.runCommand("asks");
    await minibufferOpens(editor);
    editor.minibuffer.quit();
    await running;
    expect(ran()[0]!.failure).toEqual({ kind: "quit" });
  });

  it("keeps the failure of the run that continues it", async () => {
    editor.lisp.defineFunction({
      name: "loads-first",
      doc: "",
      parameters: [],
      interactive: true,
      run: async () => {
        const run = editor.ranLog.latestRunOf("loads-first");
        await evaluate(editor, '(defcommand loads-first () (error "late"))');
        await editor.continueCommand(run, "loads-first");
      },
    });
    await editor.runCommand("loads-first");
    expect(wordsOfTheLog()).toEqual(["loads-first 1", "late"]);
    expect(ran()[0]!.failure).toEqual({ kind: "error", text: "late" });
  });
});

describe("a line sent to a shell", () => {
  it("stands under the command that started last and still runs", async () => {
    const running = editor.runCommand("asks");
    await editor.runCommand("quiet");
    editor.ranLog.sent("shell-run", "ls");
    await answer(editor, "me");
    await running;
    expect(wordsOfTheLog()).toEqual(["asks 1", "$ ls", "quiet 1"]);
  });

  it("stands on its own when no command runs", async () => {
    await editor.runCommand("quiet");
    editor.ranLog.sent("shell-run", "ls");
    expect(wordsOfTheLog()).toEqual(["quiet 1", "$ ls"]);
  });
});

describe("the 500 rows of what ran", () => {
  it("are the last ones of 501 runs", async () => {
    for (let index = 0; index < 501; index++)
      await editor.runCommand(index % 2 === 0 ? "quiet" : "other");
    expect(ran()).toHaveLength(500);
    expect(ran()[0]!.command.name).toBe("other");
  });

  it("lose the oldest command together with its lines", async () => {
    await runSending("first", 3);
    await runSending("second", 495);
    expect(wordsOfTheLog()).toHaveLength(500);
    await editor.runCommand("quiet");
    expect(wordsOfTheLog()).toHaveLength(497);
    expect(wordsOfTheLog().slice(0, 2)).toEqual(["second 1", "$ second 0"]);
  });

  it("lose the oldest lines of a command that sent more", async () => {
    await runSending("many", 501);
    expect(wordsOfTheLog()).toHaveLength(500);
    expect(wordsOfTheLog().slice(0, 2)).toEqual(["many 1", "$ many 2"]);
  });

  it("are kept to once commands that ran side by side have ended", async () => {
    const runs = [];
    for (let index = 0; index < 300; index++) {
      runs.push(editor.ranLog.started(editor.lisp.describeFunction("asks")!, "app"));
      editor.ranLog.sent("shell-run", "ls");
    }
    expect(wordsOfTheLog()).toHaveLength(600);
    for (const run of runs) editor.ranLog.ended(run);
    expect(wordsOfTheLog()).toHaveLength(500);
  });

  it("keep a command that still runs, with its newest line", async () => {
    const running = editor.runCommand("asks");
    await minibufferOpens(editor);
    editor.ranLog.sent("shell-run", "older");
    editor.ranLog.sent("shell-run", "before");
    for (let index = 0; index < 500; index++)
      await editor.runCommand(index % 2 === 0 ? "quiet" : "other");
    editor.ranLog.sent("shell-run", "after");
    await answer(editor, "me");
    await running;
    expect(wordsOfTheLog()).toHaveLength(500);
    expect(wordsOfTheLog().slice(0, 3)).toEqual(["asks 1", "$ after", "quiet 1"]);
  });

  async function runSending(name: string, lines: number): Promise<void> {
    editor.lisp.defineFunction({
      name,
      doc: "",
      parameters: [],
      interactive: true,
      run: () => {
        for (let index = 0; index < lines; index++)
          editor.ranLog.sent("shell-run", `${name} ${index}`);
      },
    });
    await editor.runCommand(name);
  }
});

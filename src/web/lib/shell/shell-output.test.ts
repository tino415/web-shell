import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LineRun } from "../../../shared/line-run";
import type { SavedSession } from "../kernel";
import type { ListContent } from "../lists/list-content.svelte";
import { textContentOf } from "../text/text-buffers";
import { box, FakeShell, far, sessionOn } from "./fake-shell";
import { installFileEditor, type FileEditor } from "./file-editor";

let fake: FakeShell;
let files: FileEditor;
let saved: SavedSession | undefined;

beforeEach(async () => {
  saved = undefined;
  fake = await FakeShell.with([sessionOn(far, "s1", { cwd: "/srv" })], {
    session: { load: () => undefined, save: (session) => (saved = session) },
    onShowOutput: async (shown, shownBefore) => files.showOutput(shown, shownBefore),
  });
  files = await installFileEditor(fake.editor, {
    machines: { connection: fake.connection, targets: () => [box, far] },
    filesAreBack: Promise.resolve(),
  });
});

afterEach(() => fake.stop());

const printed = (output: string): LineRun => ({
  ran: true,
  output,
  end: { how: "ended", exitCode: 0 },
});

async function afterAnswering(running: Promise<void>, run: LineRun): Promise<void> {
  await fake.settle();
  const { requestId } = fake.asked("runLine");
  await fake.receive({ type: "lineRan", requestId, run });
  await running;
}

const runLine = (line: string, output: string) =>
  afterAnswering(fake.editor.runCommand("shell-run", [line]), printed(output));

const runAgain = (output: string) =>
  afterAnswering(fake.editor.runCommand("run-again"), printed(output));

const outputs = () =>
  fake.editor.buffers
    .filter(({ name }) => name.startsWith("*run*"))
    .map((buffer) => [buffer.name, textContentOf(buffer)!.text()]);

describe("the buffer of a line that ran", () => {
  it("is named after the line, read-only, not modified and in a mode of its own", async () => {
    await runLine("df -h", "Filesystem\n");
    expect(fake.editor.current).toMatchObject({
      name: "*run* df -h",
      mode: "shell-output-mode",
      view: "text",
      directory: "/far:/srv",
      readOnly: true,
      modified: false,
    });
    expect(outputs()).toEqual([["*run* df -h", "Filesystem\n"]]);
  });

  it("is not among the saved buffers", async () => {
    await runLine("df -h", "Filesystem\n");
    fake.editor.keepSession();
    expect(saved).toBeDefined();
    expect(JSON.stringify(saved)).not.toContain("Filesystem");
    expect(saved!.buffers.map(({ kind }) => kind)).not.toContain("output");
  });

  it("is filled again by the same line, and another line gets one of its own", async () => {
    await runLine("df -h", "one\n");
    const buffer = fake.editor.current;
    await runLine("df -h", "two\n");
    expect(fake.editor.current).toBe(buffer);
    expect(buffer!.modified).toBe(false);
    expect(outputs()).toEqual([["*run* df -h", "two\n"]]);
    await runLine("free", "three\n");
    expect(outputs()).toEqual([
      ["*run* free", "three\n"],
      ["*run* df -h", "two\n"],
    ]);
  });

  it("is emptied by a run that prints nothing, and not made by one", async () => {
    await runLine("true", "");
    expect(outputs()).toEqual([]);
    await runLine("df -h", "one\n");
    await runLine("df -h", "");
    expect(outputs()).toEqual([["*run* df -h", ""]]);
    expect(fake.editor.echo).toBe("Nothing printed by df -h");
  });

  it("keeps no undo of the runs before", async () => {
    await runLine("df -h", "one\n");
    await runAgain("two\n");
    const text = textContentOf(fake.editor.current!)!;
    text.undo();
    expect(text.text()).toBe("two\n");
  });

  it("stays behind the buffer opened while the line ran", async () => {
    const running = fake.editor.runCommand("shell-run", ["df -h"]);
    await fake.settle();
    await fake.editor.runCommand("show-messages");
    await afterAnswering(running, printed("one\n"));
    expect(fake.shown).toBe("*Messages*");
    expect(outputs()).toEqual([["*run* df -h", "one\n"]]);
    expect(fake.editor.echo).toBe("The output of df -h is ready under Show buffers.");
  });

  it("stays behind when it is closed while its line runs again", async () => {
    await runLine("df -h", "one\n");
    const running = fake.editor.runCommand("run-again");
    await fake.settle();
    await fake.editor.runCommand("close-buffer");
    await afterAnswering(running, printed("two\n"));
    expect(fake.shown).toBe("*shell* far");
    expect(fake.editor.echo).toBe("The output of df -h is ready under Show buffers.");
  });

  it("gives the next line its machine and folder, also when they cannot be written", async () => {
    await runLine("ls", "one\n");
    const shown = { line: "ls", targetId: "local", path: "/box:/x", text: "two\n" };
    files.showOutput(shown, fake.editor.current);
    await runLine("pwd", "/box:/x\n");
    expect(fake.asked("runLine")).toMatchObject({ targetId: "local", path: "/box:/x" });
  });

  it("is refused by Save and Save as, which ask for no file", async () => {
    await runLine("df -h", "one\n");
    for (const command of ["save", "save-as"]) {
      await fake.editor.runCommand(command);
      expect(fake.editor.echo).toBe("This buffer is not saved in a file");
      expect(fake.editor.minibuffer.active).toBeUndefined();
    }
  });

  it("stands in Show buffers with its kind and folder", async () => {
    await runLine("df -h", "one\n");
    await fake.editor.runCommand("show-buffers");
    const { rows } = fake.editor.current!.content as ListContent;
    expect(rows.find(({ title }) => title === "*run* df -h")?.fields).toMatchObject({
      kind: "Output",
      folder: "/far:/srv",
    });
  });
});

describe("Run again", () => {
  const press = (stroke: string) => fake.editor.keys.pressFromKeyboard(stroke);

  it("runs the line where it ran before and logs it under shell-run", async () => {
    await runLine("df -h", "one\n");
    await fake.receive({ type: "sessionChanged", session: sessionOn(far, "s1", { cwd: "/tmp" }) });
    await runAgain("two\n");
    expect(fake.asked("runLine")).toMatchObject({
      targetId: "ssh:far",
      path: "/srv",
      line: "df -h",
    });
    expect(outputs()).toEqual([["*run* df -h", "two\n"]]);
    const rows = await fake.rowsOfMessages();
    expect(rows.slice(2, 4).map(([title]) => title)).toEqual(["Run again", "$ df -h"]);
    expect(rows[3]![1]).toBe("shell-run, in a buffer of its own");
  });

  it("keeps a folder that cannot be written as a path", async () => {
    const odd = "/box:/x";
    files.showOutput(
      { line: "ls", targetId: "local", path: odd, text: "one\n" },
      fake.editor.current,
    );
    await runAgain("two\n");
    expect(fake.asked("runLine")).toMatchObject({ targetId: "local", path: odd, line: "ls" });
    expect(outputs()).toEqual([["*run* ls", "two\n"]]);
  });

  it("is refused in any other buffer", async () => {
    await fake.editor.runCommand("run-again");
    expect(fake.editor.echo).toBe("This buffer shows no output of a line");
    expect(() => fake.asked("runLine")).toThrow();
  });

  it("is on g, and q closes the buffer", async () => {
    await runLine("df -h", "one\n");
    press("g");
    await fake.settle();
    await afterAnswering(Promise.resolve(), printed("two\n"));
    expect(outputs()).toEqual([["*run* df -h", "two\n"]]);
    press("q");
    await fake.settle();
    expect(outputs()).toEqual([]);
  });
});

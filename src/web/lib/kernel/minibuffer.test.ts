import { describe, expect, it } from "vitest";
import { LispError } from "../lisp/contract";
import { completionFrom } from "./completion";
import type { Candidate } from "./contract";
import { MinibufferSheet } from "./minibuffer.svelte";
import { createEditor } from "./start";
import { evaluate, minibufferOpens, settle } from "./test-support";

function sheet() {
  const said: string[] = [];
  return { minibuffer: new MinibufferSheet((text) => said.push(text)), said };
}

const fruit = completionFrom(["apple", "apricot", "banana"]);

describe("the minibuffer", () => {
  it("opens with the prompt and the initial input and resolves with the input as typed", async () => {
    const { minibuffer } = sheet();
    const reading = minibuffer.read({ prompt: "Name: ", initial: "draft" });
    expect(minibuffer.active).toEqual({
      prompt: "Name: ",
      input: "draft",
      candidates: [],
      selected: -1,
      takesOnlyAListedName: false,
    });
    minibuffer.setInput("final");
    minibuffer.accept();
    await expect(reading).resolves.toBe("final");
    expect(minibuffer.active).toBeUndefined();
  });

  it("allows one read at a time", async () => {
    const { minibuffer } = sheet();
    void minibuffer.read({ prompt: "First: " });
    await expect(minibuffer.read({ prompt: "Second: " })).rejects.toThrow(
      "Command attempted to use minibuffer while in minibuffer",
    );
    expect(minibuffer.active?.prompt).toBe("First: ");
  });

  it("asks the completion source again on each input", () => {
    const { minibuffer } = sheet();
    void minibuffer.read({ prompt: "Fruit: ", completion: fruit });
    expect(minibuffer.active?.candidates).toHaveLength(3);
    minibuffer.setInput("ap");
    expect(minibuffer.active?.candidates.map((candidate) => candidate.value)).toEqual([
      "apple",
      "apricot",
    ]);
  });

  it("drops a late answer for an older input", async () => {
    const { minibuffer } = sheet();
    const answers: ((candidates: Candidate[]) => void)[] = [];
    const slow = () => new Promise<Candidate[]>((resolve) => answers.push(resolve));
    void minibuffer.read({ prompt: "Slow: ", completion: slow });
    minibuffer.setInput("a");
    minibuffer.setInput("ab");
    answers[2]!([{ value: "abc" }]);
    await settle();
    answers[1]!([{ value: "old" }]);
    await settle();
    expect(minibuffer.active?.candidates).toEqual([{ value: "abc" }]);
  });

  it("keeps only the candidates that fit the input while the next ones are awaited", async () => {
    const { minibuffer } = sheet();
    const answers: ((candidates: Candidate[]) => void)[] = [];
    const slow = () => new Promise<Candidate[]>((resolve) => answers.push(resolve));
    void minibuffer.read({ prompt: "File: ", initial: "/", completion: slow });
    answers[0]!([{ value: "/etc/", continues: true }, { value: "/etc.old" }, { value: "/srv/" }]);
    await settle();
    minibuffer.setInput("/etc");
    expect(minibuffer.active?.candidates.map((candidate) => candidate.value)).toEqual([
      "/etc/",
      "/etc.old",
    ]);
    minibuffer.setInput("/nas:/");
    expect(minibuffer.active?.candidates).toEqual([]);
    minibuffer.complete();
    expect(minibuffer.active?.input).toBe("/nas:/");
    answers[2]!([{ value: "/nas:/volume1/", continues: true }]);
    await settle();
    expect(minibuffer.active?.candidates).toEqual([{ value: "/nas:/volume1/", continues: true }]);
  });

  it("drops the candidates of a folder the input went back out of", async () => {
    const { minibuffer } = sheet();
    const answers: ((candidates: Candidate[]) => void)[] = [];
    const slow = () => new Promise<Candidate[]>((resolve) => answers.push(resolve));
    void minibuffer.read({ prompt: "File: ", initial: "/nas:/etc/", completion: slow });
    answers[0]!([{ value: "/nas:/etc/hosts" }, { value: "/nas:/etc/ssh/", continues: true }]);
    await settle();
    minibuffer.setInput("/nas:/");
    expect(minibuffer.active?.candidates).toEqual([]);
    minibuffer.complete();
    expect(minibuffer.active?.input).toBe("/nas:/");
  });

  it("moves the selection from -1 and wraps both ways", () => {
    const { minibuffer } = sheet();
    void minibuffer.read({ prompt: "Fruit: ", completion: fruit });
    expect(minibuffer.active?.selected).toBe(-1);
    minibuffer.moveSelection(1);
    expect(minibuffer.active?.selected).toBe(0);
    minibuffer.moveSelection(-1);
    expect(minibuffer.active?.selected).toBe(2);
    minibuffer.moveSelection(1);
    expect(minibuffer.active?.selected).toBe(0);
    minibuffer.setInput("b");
    expect(minibuffer.active?.selected).toBe(-1);
    minibuffer.moveSelection(-1);
    expect(minibuffer.active?.selected).toBe(0);
  });

  it("accepts the input as typed without requireMatch unless a candidate was chosen", async () => {
    const { minibuffer } = sheet();
    const typed = minibuffer.read({ prompt: "Fruit: ", completion: fruit });
    minibuffer.setInput("ap");
    minibuffer.accept();
    await expect(typed).resolves.toBe("ap");
    const chosen = minibuffer.read({ prompt: "Fruit: ", completion: fruit });
    minibuffer.setInput("ap");
    minibuffer.moveSelection(1);
    minibuffer.moveSelection(1);
    minibuffer.accept();
    await expect(chosen).resolves.toBe("apricot");
  });

  it("accepts with requireMatch the selected candidate, else one equal to the input, else the first", async () => {
    const { minibuffer } = sheet();
    const source = completionFrom(["foo-bar", "foo"]);
    const selected = minibuffer.read({ prompt: "> ", completion: source, requireMatch: true });
    minibuffer.moveSelection(-1);
    minibuffer.accept();
    await expect(selected).resolves.toBe("foo");
    const equal = minibuffer.read({ prompt: "> ", completion: source, requireMatch: true });
    minibuffer.setInput("foo");
    minibuffer.accept();
    await expect(equal).resolves.toBe("foo");
    const first = minibuffer.read({ prompt: "> ", completion: source, requireMatch: true });
    minibuffer.setInput("fo");
    minibuffer.accept();
    await expect(first).resolves.toBe("foo-bar");
  });

  it("says No match and stays open when requireMatch finds nothing", () => {
    const { minibuffer, said } = sheet();
    void minibuffer.read({ prompt: "Fruit: ", completion: fruit, requireMatch: true });
    minibuffer.setInput("kiwi");
    minibuffer.accept();
    expect(said).toEqual(["No match"]);
    expect(minibuffer.active?.input).toBe("kiwi");
  });

  it("picks a candidate, and one that continues becomes the input and asks again", async () => {
    const { minibuffer } = sheet();
    const files = (input: string): Candidate[] =>
      input === "/home/" ? [{ value: "/home/notes.txt" }] : [{ value: "/home/", continues: true }];
    const reading = minibuffer.read({ prompt: "File: ", completion: files });
    minibuffer.pick({ value: "/home/", continues: true });
    expect(minibuffer.active?.input).toBe("/home/");
    expect(minibuffer.active?.candidates).toEqual([{ value: "/home/notes.txt" }]);
    minibuffer.pick({ value: "/home/notes.txt" });
    await expect(reading).resolves.toBe("/home/notes.txt");
  });

  it("completes to the longest common prefix, else to the only candidate", () => {
    const { minibuffer } = sheet();
    void minibuffer.read({
      prompt: "Command: ",
      completion: completionFrom(["switch-to-buffer", "switch-mode", "close-buffer"]),
    });
    minibuffer.setInput("sw");
    minibuffer.complete();
    expect(minibuffer.active?.input).toBe("switch-");
    minibuffer.complete();
    expect(minibuffer.active?.input).toBe("switch-");
    minibuffer.setInput("CLOSE");
    minibuffer.complete();
    expect(minibuffer.active?.input).toBe("close-buffer");
  });

  it("rejects with a quit on quit", async () => {
    const { minibuffer } = sheet();
    const reading = minibuffer.read({ prompt: "Name: " });
    minibuffer.quit();
    await expect(reading).rejects.toSatisfy(
      (error: unknown) => error instanceof LispError && error.condition === "quit",
    );
    expect(minibuffer.active).toBeUndefined();
  });
});

describe("the minibuffer keys", () => {
  it("accept, complete, move and quit through minibuffer-map alone", async () => {
    const editor = createEditor();
    const reading = editor.minibuffer.read({ prompt: "Fruit: ", completion: fruit });
    expect(editor.activeKeymaps().map((keymap) => keymap.name)).toEqual(["minibuffer-map"]);
    editor.minibuffer.setInput("ban");
    editor.keys.pressFromKeyboard("TAB");
    await settle();
    expect(editor.minibuffer.active?.input).toBe("banana");
    editor.minibuffer.setInput("ap");
    editor.keys.pressFromKeyboard("<up>");
    await settle();
    expect(editor.minibuffer.active?.selected).toBe(0);
    editor.keys.pressFromKeyboard("C-n");
    await settle();
    editor.keys.pressFromKeyboard("C-p");
    await settle();
    expect(editor.minibuffer.active?.selected).toBe(0);
    editor.keys.pressFromKeyboard("<down>");
    await settle();
    expect(editor.minibuffer.active?.selected).toBe(1);
    expect(editor.keys.pressFromKeyboard("x")).toBe("unhandled");
    editor.keys.pressFromKeyboard("RET");
    await expect(reading).resolves.toBe("apricot");
  });

  it.each([[["C-g"]], [["ESC", "ESC", "ESC"]]])("quits with %j", async (keys) => {
    const editor = createEditor();
    const reading = editor.minibuffer.read({ prompt: "Name: " });
    for (const key of keys) editor.keys.pressFromKeyboard(key);
    await expect(reading).rejects.toThrow("Quit");
    await settle();
    expect(editor.echo).toBe("Quit");
  });

  it("is offered to Lisp as read-string, completing-read and y-or-n-p", async () => {
    const editor = createEditor();
    const text = evaluate(editor, '(read-string "Name: " "draft")');
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.input).toBe("draft");
    editor.minibuffer.accept();
    expect(await text).toBe("draft");

    const choice = evaluate(editor, '(completing-read "Pick: " \'(alpha beta) t)');
    await minibufferOpens(editor);
    editor.minibuffer.setInput("be");
    editor.minibuffer.accept();
    expect(await choice).toBe("beta");

    const question = evaluate(editor, '(y-or-n-p "Really? ")');
    await minibufferOpens(editor);
    editor.minibuffer.setInput("n");
    editor.minibuffer.accept();
    expect(await question).toBeNull();
  });
});

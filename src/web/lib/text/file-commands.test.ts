import type { Extension } from "@codemirror/state";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { Editor } from "../kernel/contract";
import { createFakeEditor } from "./fake-editor";
import { createFakeMachine, refuse } from "./fake-machine";
import {
  findFile,
  openFilesAt,
  revertBuffer,
  saveBuffer,
  scratchBuffer,
  whileChangingOnDisk,
  writeFile,
  type WhereNow,
} from "./file-commands";
import { LispError } from "../lisp/contract";
import { list } from "../lisp/values";
import { defineCommands } from "./commands";
import { languageOfMode, languageOfPath, type Language } from "./languages";
import { currentTextTarget } from "./target";
import { TextBuffer } from "./text-buffer.svelte";
import { createTextBuffer, textContentOf } from "./text-buffers";
import { restoreText, savedText } from "./text-kind";

function setup() {
  const fake = createFakeEditor();
  const server = createFakeMachine();
  return { fake, server, context: { editor: fake.editor, machine: server.machine } };
}

function slowly(language: Language) {
  const loaded = Promise.withResolvers<Extension>();
  const load = vi.spyOn(language, "load").mockReturnValue(loaded.promise);
  onTestFinished(() => load.mockRestore());
  return { loads: () => loaded.resolve([]) };
}

describe("open-file", () => {
  it("opens a file in a buffer named after it and runs find-file-hook", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", () => ({ path: "/p/a.ts", text: "let a;", modifiedMs: 5 }));
    await findFile(context, "/p/a.ts");
    const buffer = fake.editor.current!;
    expect(buffer.name).toBe("a.ts");
    expect(buffer.mode).toBe("typescript-mode");
    expect(buffer.directory).toBe("/p");
    expect((buffer.content as TextBuffer).text()).toBe("let a;");
    expect(buffer.modified).toBe(false);
    expect(fake.hooks).toEqual(["find-file-hook"]);
  });

  it("shows a buffer already visiting the file instead of reading it again", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", () => ({ path: "/p/a", text: "", modifiedMs: 1 }));
    await findFile(context, "/p/a");
    await findFile(context, "/p/a");
    expect(server.calls).toHaveLength(1);
    expect(fake.buffers).toHaveLength(1);
  });

  it("two open-file of one path during a slow read open one buffer", async () => {
    const { fake, server, context } = setup();
    const readsReturn = Promise.withResolvers<void>();
    server.answer("/api/files/read", async () => {
      await readsReturn.promise;
      return { path: "/p/a.txt", text: "a", modifiedMs: 5 };
    });
    const finds = [findFile(context, "/p/a.txt"), findFile(context, "/p/a.txt")];
    readsReturn.resolve();
    await Promise.all(finds);
    expect(fake.buffers.map(({ name }) => name)).toEqual(["a.txt"]);
    expect(fake.hooks).toEqual(["find-file-hook"]);
  });

  it("does not bring back a file closed while its language loads", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", refuse("not-found", "The path does not exist."));
    const language = slowly(languageOfPath("/p/a.ts"));
    const opening = findFile(context, "/p/a.ts");
    await vi.waitFor(() => expect(fake.buffers).toHaveLength(1));
    fake.editor.kill(fake.buffers[0]!);
    language.loads();
    await opening;
    expect(fake.buffers).toEqual([]);
    expect(fake.editor.current).toBeUndefined();
    expect(fake.messages).toEqual([]);
    expect(fake.hooks).toEqual([]);
  });

  it("resolves a relative path in the current buffer's folder", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", () => ({ path: "/p/a", text: "", modifiedMs: 1 }));
    await findFile(context, "/p/a");
    server.answer("/api/files/read", () => ({ path: "/p/b", text: "", modifiedMs: 1 }));
    await findFile(context, "b");
    expect(fake.editor.current!.path).toBe("/p/b");
  });

  it("expands ~ to the home folder of the machine", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/machine", () => ({ home: "/home/u", user: "u", host: "h", shell: "sh" }));
    server.answer("/api/files/read", () => ({
      path: "/home/u/notes.org",
      text: "",
      modifiedMs: 1,
    }));
    await findFile(context, "~/notes.org");
    expect(fake.editor.current!.path).toBe("/home/u/notes.org");
  });

  it("shows the buffer visiting a file reached through ..", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", () => ({ path: "/p/a", text: "", modifiedMs: 1 }));
    await findFile(context, "/p/a");
    await findFile(context, "/p/q/../a");
    expect(fake.buffers).toHaveLength(1);
  });

  it("opens an empty buffer visiting a path that does not exist", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", refuse("not-found", "The path does not exist."));
    await findFile(context, "/p/new.md");
    const buffer = fake.editor.current!;
    expect(buffer.path).toBe("/p/new.md");
    expect((buffer.content as TextBuffer).text()).toBe("");
    expect(fake.messages).toEqual(["(New file)"]);
  });

  it("starts in the home folder when no buffer is on screen", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/machine", () => ({ home: "/home/u", user: "u", host: "h", shell: "sh" }));
    server.answer("/api/files/read", () => ({
      path: "/home/u/notes.org",
      text: "",
      modifiedMs: 1,
    }));
    expect(fake.editor.current).toBeUndefined();
    await findFile(context, "notes.org");
    expect(fake.editor.current!.path).toBe("/home/u/notes.org");
  });

  it("hands a folder to open-folder when it exists", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", refuse("is-a-directory", "The path is a folder."));
    await expect(findFile(context, "/p")).rejects.toThrow("/p is a folder");
    const opened: unknown[] = [];
    fake.lispFunctions.set("open-folder", (path) => {
      opened.push(path);
      return null;
    });
    await findFile(context, "/p");
    expect(opened).toEqual(["/p"]);
  });

  it.each(["binary", "too-large"] as const)("turns %s into a user-error", async (code) => {
    const { server, context } = setup();
    server.answer("/api/files/read", refuse(code, "The server sentence."));
    await expect(findFile(context, "/p/x")).rejects.toMatchObject({
      condition: "user-error",
      message: "The server sentence.",
    });
  });
});

describe("save", () => {
  async function opened(text = "a") {
    const env = setup();
    env.server.answer("/api/files/read", () => ({ path: "/p/f", text, modifiedMs: 5 }));
    await findFile(env.context, "/p/f");
    const target = currentTextTarget(env.fake.editor);
    env.fake.hooks.length = 0;
    env.fake.messages.length = 0;
    return { ...env, target };
  }

  it("writes with the modifiedMs it read and runs after-save-hook", async () => {
    const { fake, server, context, target } = await opened();
    target.text.insertAtPoint("b");
    server.answer("/api/files/write", () => ({ path: "/p/f", modifiedMs: 9 }));
    await saveBuffer(context, target);
    expect(server.calls.at(-1)).toEqual({
      path: "/api/files/write",
      request: { path: "/p/f", text: "ba", expectedModifiedMs: 5 },
    });
    expect(target.buffer.modified).toBe(false);
    expect(target.text.modifiedMs).toBe(9);
    expect(fake.messages).toEqual(["Wrote /p/f"]);
    expect(fake.hooks).toEqual(["after-save-hook"]);
  });

  it("says when nothing needs saving", async () => {
    const { fake, server, context, target } = await opened();
    await saveBuffer(context, target);
    expect(server.calls).toHaveLength(1);
    expect(fake.messages).toEqual(["(No changes need to be saved)"]);
  });

  it("asks before overwriting a file changed on disk", async () => {
    const { fake, server, context, target } = await opened();
    target.text.insertAtPoint("b");
    const questions: unknown[] = [];
    fake.lispFunctions.set("y-or-n-p", (question) => {
      questions.push(question);
      return true;
    });
    server.answer("/api/files/write", refuse("changed-on-disk", "Changed."));
    server.answer("/api/files/write", () => ({ path: "/p/f", modifiedMs: 11 }));
    await saveBuffer(context, target);
    expect(questions).toEqual(["f changed on disk; save anyway? "]);
    expect(server.calls.at(-1)?.request).toEqual({ path: "/p/f", text: "ba" });
    expect(target.buffer.modified).toBe(false);
  });

  it("keeps the buffer modified when the overwrite is declined", async () => {
    const { fake, server, context, target } = await opened();
    target.text.insertAtPoint("b");
    fake.lispFunctions.set("y-or-n-p", () => null);
    server.answer("/api/files/write", refuse("changed-on-disk", "Changed."));
    await saveBuffer(context, target);
    expect(target.buffer.modified).toBe(true);
    expect(fake.messages).toEqual(["Not saved"]);
    expect(fake.hooks).toEqual([]);
  });

  it("asks for a file when the buffer has none", async () => {
    const { fake, server, context } = setup();
    await scratchBuffer(fake.editor);
    const target = currentTextTarget(fake.editor);
    target.text.insertAtPoint("(+ 1 2)");
    fake.parameterAnswers.push("/p/s.el");
    server.answer("/api/files/write", () => ({ path: "/p/s.el", modifiedMs: 3 }));
    await saveBuffer(context, target);
    expect(fake.prompts).toEqual(["File to save in: "]);
    expect(server.calls[0]?.request).toEqual({
      path: "/p/s.el",
      text: "(+ 1 2)",
      expectedModifiedMs: "absent",
    });
    expect(target.buffer.path).toBe("/p/s.el");
    expect(target.buffer.name).toBe("s.el");
  });

  it("writes a new file expecting it to be absent", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", refuse("not-found", "Missing."));
    await findFile(context, "/p/n.txt");
    const target = currentTextTarget(fake.editor);
    server.answer("/api/files/write", () => ({ path: "/p/n.txt", modifiedMs: 2 }));
    await saveBuffer(context, target);
    expect(server.calls.at(-1)?.request).toEqual({
      path: "/p/n.txt",
      text: "",
      expectedModifiedMs: "absent",
    });
  });
});

describe("save-buffers", () => {
  const pathOf = (request: unknown) => (request as { path: string }).path;

  async function withAListOverFiles(...paths: string[]) {
    const env = setup();
    defineCommands({ ...env.context, search: { last: undefined } });
    env.server.answer("/api/files/read", (request) => ({
      path: pathOf(request),
      text: "a",
      modifiedMs: 5,
    }));
    for (const path of paths) await findFile(env.context, path);
    env.fake.editor.show(
      env.fake.editor.createBuffer({ kind: "list", name: "*Buffers*", mode: "m", content: {} }),
    );
    env.fake.messages.length = 0;
    const change = (name: string) =>
      textContentOf(env.fake.editor.bufferNamed(name)!)!.insertAtPoint("b");
    return { ...env, change };
  }

  it("saves each changed file named while a list is the current buffer", async () => {
    const { fake, server, change } = await withAListOverFiles("/p/f", "/p/g", "/p/h");
    change("f");
    change("g");
    server.answer("/api/files/write", (request) => ({
      path: pathOf(request),
      modifiedMs: 9,
    }));
    await fake.run("save-buffers", list("f", "h", "*Buffers*"));
    expect(fake.messages).toEqual(["Wrote /p/f"]);
    expect(fake.editor.bufferNamed("f")!.modified).toBe(false);
    expect(fake.editor.bufferNamed("g")!.modified).toBe(true);
    expect(fake.editor.current!.name).toBe("*Buffers*");
  });

  it("saves the others when one is refused, and then names that one", async () => {
    const { fake, server, change } = await withAListOverFiles("/p/f", "/p/g");
    change("f");
    change("g");
    server.answer("/api/files/write", (request) =>
      pathOf(request) === "/p/f"
        ? refuse("permission-denied", "Permission denied")()
        : { path: pathOf(request), modifiedMs: 9 },
    );
    await expect(fake.run("save-buffers", list("f", "g"))).rejects.toThrow(
      "Not saved: f: Permission denied",
    );
    expect(fake.messages).toEqual(["Wrote /p/g"]);
  });

  it("names a changed buffer without a file, and takes buffers for names", async () => {
    const { fake, server, change } = await withAListOverFiles("/p/f");
    change("f");
    server.answer("/api/files/write", (request) => ({ path: pathOf(request), modifiedMs: 9 }));
    await scratchBuffer(fake.editor);
    change("*scratch*");
    await expect(
      fake.run("save-buffers", list(...(fake.editor.buffers as never[]))),
    ).rejects.toThrow("Not saved: *scratch*: it has no file");
    expect(fake.messages).toEqual(["Wrote /p/f"]);
  });

  it("names the refused one when the question of the next is quit", async () => {
    const { fake, server, change } = await withAListOverFiles("/p/f", "/p/g");
    change("f");
    change("g");
    server.answer("/api/files/write", (request) => {
      if (pathOf(request) === "/p/f") refuse("permission-denied", "Permission denied")();
      throw new LispError("quit", "Quit");
    });
    await expect(fake.run("save-buffers", list("f", "g"))).rejects.toThrow(
      "Not saved: f: Permission denied",
    );
  });

  it("says so when none has changes", async () => {
    const { fake } = await withAListOverFiles("/p/f");
    await fake.run("save-buffers", list("f"));
    expect(fake.messages).toEqual(["(No changes need to be saved)"]);
  });
});

describe("saves of one buffer at the same time", () => {
  async function editedWithSlowWrites() {
    const env = setup();
    env.server.answer("/api/files/read", () => ({ path: "/p/a.txt", text: "a", modifiedMs: 5 }));
    await findFile(env.context, "/p/a.txt");
    const target = currentTextTarget(env.fake.editor);
    target.text.insertAtPoint("b");
    const questions: unknown[] = [];
    env.fake.lispFunctions.set("y-or-n-p", (question) => {
      questions.push(question);
      return null;
    });
    const writesReturn = Promise.withResolvers<void>();
    const answerWrite = (answer: () => unknown) =>
      env.server.answer("/api/files/write", () => writesReturn.promise.then(answer));
    const written = () =>
      env.server.calls
        .filter(({ path }) => path === "/api/files/write")
        .map(({ request }) => (request as { path: string }).path);
    return {
      ...env,
      target,
      questions,
      answerWrite,
      written,
      letWritesReturn: writesReturn.resolve,
    };
  }

  it("a second save waits for the first and asks nothing", async () => {
    const env = await editedWithSlowWrites();
    env.answerWrite(() => ({ path: "/p/a.txt", modifiedMs: 6 }));
    env.answerWrite(refuse("changed-on-disk", "Changed."));
    const saves = [saveBuffer(env.context, env.target), saveBuffer(env.context, env.target)];
    env.letWritesReturn();
    await Promise.all(saves);
    expect(env.questions).toEqual([]);
    expect(env.written()).toEqual(["/p/a.txt"]);
    expect(env.fake.messages).toEqual(["Wrote /p/a.txt", "(No changes need to be saved)"]);
  });

  it("a second save writes what was typed during the first", async () => {
    const env = await editedWithSlowWrites();
    env.answerWrite(() => ({ path: "/p/a.txt", modifiedMs: 6 }));
    env.answerWrite(() => ({ path: "/p/a.txt", modifiedMs: 7 }));
    const first = saveBuffer(env.context, env.target);
    env.target.text.insertAtPoint("c");
    const second = saveBuffer(env.context, env.target);
    env.letWritesReturn();
    await Promise.all([first, second]);
    expect(env.server.calls.at(-1)?.request).toEqual({
      path: "/p/a.txt",
      text: "bca",
      expectedModifiedMs: 6,
    });
    expect(env.target.buffer.modified).toBe(false);
  });

  it("a second save asks nothing after the first was refused", async () => {
    const env = await editedWithSlowWrites();
    env.answerWrite(refuse("changed-on-disk", "Changed."));
    const saves = [saveBuffer(env.context, env.target), saveBuffer(env.context, env.target)];
    env.letWritesReturn();
    await Promise.all(saves);
    expect(env.questions).toEqual(["a.txt changed on disk; save anyway? "]);
    expect(env.fake.messages).toEqual(["Not saved"]);
    await saveBuffer(env.context, env.target);
    expect(env.questions).toHaveLength(2);
  });

  it("a save goes on after a Save as that was refused", async () => {
    const env = await editedWithSlowWrites();
    env.answerWrite(refuse("exists", "Exists."));
    env.answerWrite(() => ({ path: "/p/a.txt", modifiedMs: 6 }));
    const saveAs = writeFile(env.context, env.target, "/p/b.txt");
    const save = saveBuffer(env.context, env.target);
    env.letWritesReturn();
    await Promise.all([saveAs, save]);
    expect(env.written()).toEqual(["/p/b.txt", "/p/a.txt"]);
    expect(env.fake.messages).toEqual(["Not saved", "Wrote /p/a.txt"]);
  });

  it("a save right after one that found nothing to save writes what was typed", async () => {
    const env = await editedWithSlowWrites();
    env.answerWrite(() => ({ path: "/p/a.txt", modifiedMs: 6 }));
    env.letWritesReturn();
    await saveBuffer(env.context, env.target);
    const nothingToSave = saveBuffer(env.context, env.target);
    env.target.text.insertAtPoint("c");
    await Promise.all([nothingToSave, saveBuffer(env.context, env.target)]);
    expect(env.target.buffer.modified).toBe(false);
  });

  it("a save after Save as under ~ writes to the new file", async () => {
    const env = await editedWithSlowWrites();
    env.server.answer("/api/machine", () => ({
      home: "/home/u",
      user: "u",
      host: "h",
      shell: "s",
    }));
    env.answerWrite(() => ({ path: "/home/u/copy.txt", modifiedMs: 6 }));
    env.letWritesReturn();
    const saveAs = writeFile(env.context, env.target, "~/copy.txt");
    await Promise.all([saveAs, saveBuffer(env.context, env.target)]);
    expect(env.written()).toEqual(["/home/u/copy.txt"]);
    expect(env.fake.messages).toEqual(["Wrote /home/u/copy.txt", "(No changes need to be saved)"]);
  });

  it("a hook that saves does not hang the save", async () => {
    const env = await editedWithSlowWrites();
    env.answerWrite(() => ({ path: "/p/a.txt", modifiedMs: 6 }));
    env.letWritesReturn();
    env.fake.editor.runHook = () => saveBuffer(env.context, env.target);
    await saveBuffer(env.context, env.target);
    expect(env.fake.messages).toEqual(["Wrote /p/a.txt", "(No changes need to be saved)"]);
  });

  it("Save as goes on after a save that failed, in the folder it was asked from", async () => {
    const env = await editedWithSlowWrites();
    env.answerWrite(refuse("unreachable", "No connection."));
    env.answerWrite(() => ({ path: "/p/copy.txt", modifiedMs: 6 }));
    const failing = expect(saveBuffer(env.context, env.target)).rejects.toThrow("No connection.");
    const saveAs = writeFile(env.context, env.target, "copy.txt");
    const other = await createTextBuffer(env.fake.editor, { path: "/other/z.txt", text: "" });
    env.fake.editor.show(other);
    env.letWritesReturn();
    await Promise.all([failing, saveAs]);
    expect(env.written()).toEqual(["/p/a.txt", "/p/copy.txt"]);
    expect(env.target.buffer.path).toBe("/p/copy.txt");
  });
});

describe("a revert beside another command of the same buffer", () => {
  async function editedOnASlowDisk() {
    const env = setup();
    const files = new Map([["/p/a.txt", { text: "old", modifiedMs: 1 }]]);
    const readsReturn = Promise.withResolvers<void>();
    const writesReturn = Promise.withResolvers<void>();
    env.server.answer("/api/files/read", async (request) => {
      const { path } = request as { path: string };
      const file = files.get(path);
      if (env.server.calls.length > 1) await readsReturn.promise;
      return { path, ...file };
    });
    env.server.answer("/api/files/write", async (request) => {
      const { path, text } = request as { path: string; text: string };
      await writesReturn.promise;
      files.set(path, { text, modifiedMs: 2 });
      return { path, modifiedMs: 2 };
    });
    const questions: unknown[] = [];
    env.fake.lispFunctions.set("y-or-n-p", (question) => {
      questions.push(question);
      return null;
    });
    await findFile(env.context, "/p/a.txt");
    const target = currentTextTarget(env.fake.editor);
    return {
      ...env,
      target,
      files,
      questions,
      async letWritesReturn() {
        writesReturn.resolve();
        await new Promise((resolve) => setTimeout(resolve));
      },
      letReadsReturn: readsReturn.resolve,
    };
  }

  it("asks before it drops what was typed while it read the file", async () => {
    const env = await editedOnASlowDisk();
    const revert = revertBuffer(env.context, env.target);
    env.target.text.insertAtPoint("typed ");
    env.letReadsReturn();
    await revert;
    expect(env.questions).toEqual(["Revert buffer from file /p/a.txt? "]);
    expect(env.target.text.text()).toBe("typed old");
  });

  it("a save during it keeps the text on screen the one on disk", async () => {
    const env = await editedOnASlowDisk();
    const revert = revertBuffer(env.context, env.target);
    env.target.text.insertAtPoint("typed ");
    const save = saveBuffer(env.context, env.target);
    await env.letWritesReturn();
    env.letReadsReturn();
    await Promise.all([revert, save]);
    expect(env.target.text.text()).toBe("typed old");
    expect(env.files.get("/p/a.txt")).toEqual({ text: "typed old", modifiedMs: 2 });
    expect(env.target.buffer.modified).toBe(false);
  });

  it("during a Save as it takes the text of the new file", async () => {
    const env = await editedOnASlowDisk();
    env.target.text.insertAtPoint("typed ");
    const saveAs = writeFile(env.context, env.target, "/p/new.txt");
    const revert = revertBuffer(env.context, env.target);
    await env.letWritesReturn();
    env.letReadsReturn();
    await Promise.all([saveAs, revert]);
    expect(env.target.buffer.path).toBe("/p/new.txt");
    expect(env.target.text.text()).toBe("typed old");
    expect(env.fake.messages).toEqual(["Wrote /p/new.txt", "Reverted new.txt"]);
  });

  it("asks nothing after the one before it was declined", async () => {
    const env = await editedOnASlowDisk();
    env.target.text.insertAtPoint("typed ");
    env.letReadsReturn();
    await Promise.all([
      revertBuffer(env.context, env.target),
      revertBuffer(env.context, env.target),
    ]);
    expect(env.questions).toEqual(["Revert buffer from file /p/a.txt? "]);
  });

  it("goes on after a save that failed", async () => {
    const env = setup();
    env.server.answer("/api/files/read", () => ({ path: "/p/a.txt", text: "old", modifiedMs: 1 }));
    env.server.answer("/api/files/write", refuse("unreachable", "No connection."));
    env.fake.lispFunctions.set("y-or-n-p", () => true);
    await findFile(env.context, "/p/a.txt");
    const target = currentTextTarget(env.fake.editor);
    target.text.insertAtPoint("typed ");
    const failing = expect(saveBuffer(env.context, target)).rejects.toThrow("No connection.");
    await Promise.all([failing, revertBuffer(env.context, target)]);
    expect(target.text.text()).toBe("old");
  });
});

describe("Save as onto a file that is open", () => {
  async function twoOpenFiles() {
    const env = setup();
    env.server.answer("/api/files/read", (request) => {
      const { path } = request as { path: string };
      return { path, text: path, modifiedMs: 1 };
    });
    let duringTheWrite = () => {};
    env.server.answer("/api/files/write", refuse("exists", "Exists."));
    env.server.answer("/api/files/write", () => {
      duringTheWrite();
      return { path: "/p/b.txt", modifiedMs: 2 };
    });
    const questions: unknown[] = [];
    env.fake.lispFunctions.set("y-or-n-p", (question) => {
      questions.push(question);
      return true;
    });
    await findFile(env.context, "/p/b.txt");
    const replaced = currentTextTarget(env.fake.editor);
    await findFile(env.context, "/p/a.txt");
    return {
      ...env,
      replaced,
      questions,
      target: currentTextTarget(env.fake.editor),
      duringTheWrite: (run: () => void) => (duringTheWrite = run),
    };
  }

  it("closes the buffer whose file it replaced", async () => {
    const env = await twoOpenFiles();
    await writeFile(env.context, env.target, "/p/b.txt");
    expect(env.fake.buffers).toEqual([env.target.buffer]);
    expect(env.target.buffer.name).toBe("b.txt");
  });

  it("a save of a buffer with no file closes it too", async () => {
    const env = await twoOpenFiles();
    await scratchBuffer(env.fake.editor);
    env.fake.parameterAnswers.push("/p/b.txt");
    await saveBuffer(env.context, currentTextTarget(env.fake.editor));
    expect(env.fake.buffers.map(({ name }) => name)).toEqual(["b.txt", "a.txt"]);
  });

  it("writes nothing while that buffer has unsaved changes", async () => {
    const env = await twoOpenFiles();
    env.replaced.text.insertAtPoint("draft ");
    await expect(writeFile(env.context, env.target, "/p/b.txt")).rejects.toThrow(
      "b.txt is open with unsaved changes; save or close it first",
    );
    expect(env.server.calls.map(({ path }) => path)).not.toContain("/api/files/write");
    expect(env.target.buffer.path).toBe("/p/a.txt");
  });

  it("leaves it open when the overwrite is declined", async () => {
    const env = await twoOpenFiles();
    env.fake.lispFunctions.set("y-or-n-p", () => null);
    await writeFile(env.context, env.target, "/p/b.txt");
    expect(env.fake.buffers).toHaveLength(2);
    expect(env.target.buffer.path).toBe("/p/a.txt");
  });

  it("keeps it when text was typed in it during the write, and its next save asks", async () => {
    const env = await twoOpenFiles();
    env.server.answer("/api/files/write", refuse("changed-on-disk", "Changed."));
    env.duringTheWrite(() => env.replaced.text.insertAtPoint("draft "));
    await writeFile(env.context, env.target, "/p/b.txt");
    expect(env.fake.buffers).toContain(env.replaced.buffer);
    expect(env.replaced.text.text()).toBe("draft /p/b.txt");
    env.fake.lispFunctions.set("y-or-n-p", (question) => {
      env.questions.push(question);
      return null;
    });
    await saveBuffer(env.context, env.replaced);
    expect(env.server.calls.at(-1)!.request).toMatchObject({ expectedModifiedMs: 1 });
    expect(env.questions).toEqual([
      "File b.txt exists; overwrite? ",
      "b.txt changed on disk; save anyway? ",
    ]);
  });

  it("writes nothing while a second buffer on that file has unsaved changes", async () => {
    const env = await twoOpenFiles();
    const second = await createTextBuffer(env.fake.editor, { path: "/p/b.txt", text: "" });
    textContentOf(second)!.insertAtPoint("draft ");
    await expect(writeFile(env.context, env.target, "/p/b.txt")).rejects.toThrow(
      "b.txt<2> is open with unsaved changes; save or close it first",
    );
  });

  it("writes nothing when that buffer was marked as saved and then edited", async () => {
    const env = await twoOpenFiles();
    env.replaced.text.insertAtPoint("draft ");
    env.replaced.buffer.modified = false;
    await expect(writeFile(env.context, env.target, "/p/b.txt")).rejects.toThrow(
      "b.txt is open with unsaved changes; save or close it first",
    );
  });

  it("shows the saved buffer when the one it closes is on screen", async () => {
    const env = await twoOpenFiles();
    await scratchBuffer(env.fake.editor);
    env.duringTheWrite(() => env.fake.editor.show(env.replaced.buffer));
    await writeFile(env.context, env.target, "/p/b.txt");
    expect(env.fake.editor.current).toBe(env.target.buffer);
  });

  it("is not undone by an open of that file whose language still loads", async () => {
    const env = setup();
    const languageLoads = Promise.withResolvers<Extension>();
    const typescript = languageOfPath("/p/b.ts") as Required<Language>;
    const slowLanguage = vi.spyOn(typescript, "load").mockReturnValue(languageLoads.promise);
    onTestFinished(() => slowLanguage.mockRestore());
    env.server.answer("/api/files/read", (request) => ({
      path: (request as { path: string }).path,
      text: "old",
      modifiedMs: 1,
    }));
    env.server.answer("/api/files/write", refuse("exists", "Exists."));
    env.server.answer("/api/files/write", () => ({ path: "/p/b.ts", modifiedMs: 2 }));
    env.fake.lispFunctions.set("y-or-n-p", () => true);
    await findFile(env.context, "/p/a.txt");
    const target = currentTextTarget(env.fake.editor);
    const opening = findFile(env.context, "/p/b.ts");
    await vi.waitFor(() => expect(env.fake.buffers).toHaveLength(2));
    const saveAs = writeFile(env.context, target, "/p/b.ts");
    await vi.waitFor(() => expect(env.fake.messages).toContain("Wrote /p/b.ts"));
    languageLoads.resolve([]);
    await Promise.all([opening, saveAs]);
    expect(env.fake.buffers).toEqual([target.buffer]);
  });

  it("keeps it when its file was gone from the disk, as no other copy of its text is left", async () => {
    const env = setup();
    env.server.answer("/api/files/read", (request) => {
      const { path } = request as { path: string };
      return { path, text: path, modifiedMs: 1 };
    });
    env.server.answer("/api/files/write", () => ({ path: "/p/b.txt", modifiedMs: 2 }));
    await findFile(env.context, "/p/b.txt");
    const gone = currentTextTarget(env.fake.editor);
    await findFile(env.context, "/p/a.txt");
    const target = currentTextTarget(env.fake.editor);
    await writeFile(env.context, target, "/p/b.txt");
    expect(env.fake.buffers).toEqual([target.buffer, gone.buffer]);
    expect(gone.text.text()).toBe("/p/b.txt");
    expect(gone.buffer.modified).toBe(true);
    await saveBuffer(env.context, gone);
    expect(env.server.calls.at(-1)!.request).toMatchObject({ expectedModifiedMs: 1 });
  });

  it("closes an empty buffer of a file that was never saved", async () => {
    const env = setup();
    env.server.answer("/api/files/read", refuse("not-found", "Missing."));
    env.server.answer("/api/files/write", () => ({ path: "/p/b.txt", modifiedMs: 2 }));
    await findFile(env.context, "/p/b.txt");
    await scratchBuffer(env.fake.editor);
    const target = currentTextTarget(env.fake.editor);
    await writeFile(env.context, target, "/p/b.txt");
    expect(env.fake.buffers).toEqual([target.buffer]);
  });

  it("closes nothing when the saved buffer was closed during the write", async () => {
    const env = await twoOpenFiles();
    env.duringTheWrite(() => env.fake.editor.kill(env.target.buffer));
    await writeFile(env.context, env.target, "/p/b.txt");
    expect(env.fake.buffers).toEqual([env.replaced.buffer]);
  });

  it("a save that waits for it goes to the new file when the buffer was closed meanwhile", async () => {
    const env = await twoOpenFiles();
    env.duringTheWrite(() => {
      env.target.text.insertAtPoint("typed ");
      env.fake.editor.kill(env.target.buffer);
      env.duringTheWrite(() => {});
    });
    const saveAs = writeFile(env.context, env.target, "/p/b.txt");
    await Promise.all([saveAs, saveBuffer(env.context, env.target)]);
    expect(env.server.calls.at(-1)!.request).toEqual({
      path: "/p/b.txt",
      text: "typed /p/a.txt",
      expectedModifiedMs: 2,
    });
  });
});

describe("saving into a folder that does not exist", () => {
  async function newFileIn(
    folder: string,
    answer: true | null,
    firstRefusals = [refuse("not-found", "No such file or folder.")],
  ) {
    const env = setup();
    env.server.answer("/api/files/read", refuse("not-found", "Missing."));
    await findFile(env.context, `${folder}/init.lisp`);
    env.fake.messages.length = 0;
    const questions: unknown[] = [];
    env.fake.lispFunctions.set("y-or-n-p", (question) => {
      questions.push(question);
      return answer;
    });
    for (const refusal of firstRefusals) env.server.answer("/api/files/write", refusal);
    env.server.answer("/api/files/write", () => ({ path: `${folder}/init.lisp`, modifiedMs: 2 }));
    return { ...env, questions, target: currentTextTarget(env.fake.editor) };
  }

  it("asks to make the folder, makes it and writes", async () => {
    const { fake, server, context, target, questions } = await newFileIn("/p/config", true);
    server.answer("/api/files/stat", refuse("not-found", "No such file or folder."));
    server.answer("/api/files/make-directory", () => ({ path: "/p/config" }));
    await saveBuffer(context, target);
    expect(questions).toEqual(["Make missing folder /p/config? "]);
    expect(server.calls.slice(-2)).toEqual([
      { path: "/api/files/make-directory", request: { path: "/p/config" } },
      {
        path: "/api/files/write",
        request: { path: "/p/config/init.lisp", text: "", expectedModifiedMs: "absent" },
      },
    ]);
    expect(fake.messages).toEqual(["Wrote /p/config/init.lisp"]);
  });

  it("makes nothing and says so when the answer is no", async () => {
    const { fake, server, context, target } = await newFileIn("/p/config", null);
    server.answer("/api/files/stat", refuse("not-found", "No such file or folder."));
    await saveBuffer(context, target);
    expect(server.calls.at(-1)?.path).toBe("/api/files/stat");
    expect(fake.messages).toEqual(["Not saved"]);
  });

  it("asks for the folder too when an opened file is gone with it", async () => {
    const { fake, server, context, target, questions } = await newFileIn("/p/config", true, [
      refuse("changed-on-disk", "Changed."),
      refuse("not-found", "No such file or folder."),
    ]);
    server.answer("/api/files/stat", refuse("not-found", "No such file or folder."));
    server.answer("/api/files/make-directory", () => ({ path: "/p/config" }));
    await saveBuffer(context, target);
    expect(questions).toEqual([
      "init.lisp changed on disk; save anyway? ",
      "Make missing folder /p/config? ",
    ]);
    expect(fake.messages).toEqual(["Wrote /p/config/init.lisp"]);
  });

  it("asks nothing when the folder is there", async () => {
    const { server, context, target, questions } = await newFileIn("/p/config", true);
    server.answer("/api/files/stat", () => ({ path: "/p/config" }));
    await expect(saveBuffer(context, target)).rejects.toThrow("No such file or folder.");
    expect(questions).toEqual([]);
  });
});

describe("a buffer of another kind that shows text", () => {
  it.each(["save", "save-as"])("is refused by %s, which asks for no file", async (command) => {
    const { fake, server } = setup();
    defineCommands({ editor: fake.editor, machine: server.machine, search: { last: undefined } });
    const content = new TextBuffer({ text: "printed" });
    fake.editor.show(
      fake.editor.createBuffer({ kind: "output", name: "*run* ls", mode: "m", content }),
    );
    await expect(fake.run(command)).rejects.toThrow("This buffer is not saved in a file");
    expect(fake.prompts).toEqual([]);
    expect(server.calls).toEqual([]);
  });
});

describe("save-as and revert", () => {
  it("runs after-save-hook once the buffer has its new name", async () => {
    const { fake, server, context } = setup();
    await scratchBuffer(fake.editor);
    const target = currentTextTarget(fake.editor);
    server.answer("/api/files/write", () => ({ path: "/q/b.py", modifiedMs: 4 }));
    const namesInHook: string[] = [];
    fake.editor.runHook = async () => {
      namesInHook.push(target.buffer.name);
    };
    await writeFile(context, target, "/q/b.py");
    expect(namesInHook).toEqual(["b.py"]);
  });

  it("writes to another path and visits it", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", () => ({ path: "/p/a.txt", text: "x", modifiedMs: 1 }));
    await findFile(context, "/p/a.txt");
    const target = currentTextTarget(fake.editor);
    server.answer("/api/files/write", () => ({ path: "/q/b.py", modifiedMs: 4 }));
    await writeFile(context, target, "/q/b.py");
    expect(target.buffer).toMatchObject({ path: "/q/b.py", name: "b.py", mode: "python-mode" });
    expect(target.buffer.directory).toBe("/q");
  });

  it("writes to a path under ~, normalised", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", () => ({ path: "/p/a.txt", text: "x", modifiedMs: 1 }));
    await findFile(context, "/p/a.txt");
    const target = currentTextTarget(fake.editor);
    server.answer("/api/machine", () => ({ home: "/home/u", user: "u", host: "h", shell: "sh" }));
    server.answer("/api/files/write", () => ({ path: "/home/u/b.txt", modifiedMs: 4 }));
    await writeFile(context, target, "~/q/../b.txt");
    expect(target.buffer.path).toBe("/home/u/b.txt");
  });

  it("saves a CRLF file with its CRLF line endings", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", () => ({
      path: "/p/w.txt",
      text: "a\r\nb\r\n",
      modifiedMs: 1,
    }));
    await findFile(context, "/p/w.txt");
    const target = currentTextTarget(fake.editor);
    target.text.insertAtPoint("x");
    server.answer("/api/files/write", () => ({ path: "/p/w.txt", modifiedMs: 2 }));
    await saveBuffer(context, target);
    expect(server.calls.at(-1)?.request).toEqual({
      path: "/p/w.txt",
      text: "xa\r\nb\r\n",
      expectedModifiedMs: 1,
    });
  });

  it("reverts to a file that got shorter and takes its line endings", async () => {
    const { fake, server, context } = setup();
    const onDisk = (text: string) => () => ({ path: "/p/a", text, modifiedMs: 1 });
    server.answer("/api/files/read", onDisk("ab\r\ncd\r\nef\r\n"));
    server.answer("/api/files/read", onDisk("a\r\nb\r\nc\r\n"));
    server.answer("/api/files/read", onDisk("a\nb\n"));
    await findFile(context, "/p/a");
    const target = currentTextTarget(fake.editor);
    target.text.moveTo(target.text.state.doc.length);
    await revertBuffer(context, target);
    expect(target.text.fileText()).toBe("a\r\nb\r\nc\r\n");
    await revertBuffer(context, target);
    expect(target.text.fileText()).toBe("a\nb\n");
    expect(target.buffer.modified).toBe(false);
  });

  it("reverts to the file on disk", async () => {
    const { fake, server, context } = setup();
    server.answer("/api/files/read", () => ({ path: "/p/a", text: "disk", modifiedMs: 1 }));
    await findFile(context, "/p/a");
    const target = currentTextTarget(fake.editor);
    target.text.insertAtPoint("edit ");
    fake.lispFunctions.set("y-or-n-p", () => true);
    await revertBuffer(context, target);
    expect(target.text.text()).toBe("disk");
    expect(target.buffer.modified).toBe(false);
  });
});

async function withOpenFiles(...paths: string[]) {
  const env = setup();
  env.server.answer("/api/files/read", (request) => {
    const { path } = request as { path: string };
    return { path, text: path, modifiedMs: 1 };
  });
  for (const path of paths) await findFile(env.context, path);
  return env;
}

describe("open files whose path changes on disk", () => {
  const movedTo =
    (from: string, to: string): WhereNow =>
    async (path) => ({ path: to + path.slice(from.length) });

  function openPaths(editor: Editor): string[] {
    return editor.buffers.map(({ path }) => path!).sort();
  }

  it("follow it with their unsaved text, those in a folder too", async () => {
    const { fake } = await withOpenFiles("/p/app/a.ts", "/p/app/src/b.md", "/p/app2/c.txt");
    const { editor } = fake;
    const b = editor.bufferVisiting("/p/app/src/b.md")!;
    textContentOf(b)!.replaceAll("edited");
    await whileChangingOnDisk(editor, ["/p/app"], async () => movedTo("/p/app", "/p/lib"));
    expect(openPaths(editor)).toEqual(["/p/app2/c.txt", "/p/lib/a.ts", "/p/lib/src/b.md"]);
    expect(b).toMatchObject({ directory: "/p/lib/src", name: "b.md", modified: true });
    expect(textContentOf(b)!.text()).toBe("edited");
    expect(textContentOf(b)!.modifiedMs).toBe(1);
  });

  it("take the mode of their new name", async () => {
    const { fake } = await withOpenFiles("/p/a.txt");
    const buffer = fake.editor.bufferVisiting("/p/a.txt")!;
    await whileChangingOnDisk(fake.editor, ["/p/a.txt"], async () =>
      movedTo("/p/a.txt", "/p/a.md"),
    );
    expect(buffer).toMatchObject({ name: "a.md", mode: languageOfPath("/p/a.md").mode });
  });

  it("keep a mode picked by hand when only their folder is renamed", async () => {
    const { fake } = await withOpenFiles("/p/app/a.txt");
    const buffer = fake.editor.bufferVisiting("/p/app/a.txt")!;
    buffer.mode = "chosen-mode";
    await whileChangingOnDisk(fake.editor, ["/p/app"], async () => movedTo("/p/app", "/p/lib"));
    expect(buffer).toMatchObject({ path: "/p/lib/a.txt", mode: "chosen-mode" });
  });

  it("stay as they are when nothing moved", async () => {
    const { fake } = await withOpenFiles("/p/a.txt");
    const buffer = fake.editor.bufferVisiting("/p/a.txt")!;
    buffer.mode = "chosen-mode";
    await whileChangingOnDisk(fake.editor, ["/p"], async () => async (path) => ({ path }));
    expect(buffer).toMatchObject({ path: "/p/a.txt", mode: "chosen-mode" });
  });

  it("are saved under the new name by a save asked for meanwhile", async () => {
    const { fake, server, context } = await withOpenFiles("/p/a.txt");
    server.answer("/api/files/write", (request) => ({ ...(request as object), modifiedMs: 2 }));
    const target = currentTextTarget(fake.editor);
    target.text.replaceAll("edited");
    const moved = Promise.withResolvers<WhereNow>();
    const changing = whileChangingOnDisk(fake.editor, ["/p/a.txt"], () => moved.promise);
    const saving = saveBuffer(context, target);
    await new Promise((resolve) => setTimeout(resolve));
    const writes = () => server.calls.filter(({ path }) => path === "/api/files/write");
    expect(writes()).toEqual([]);
    moved.resolve(movedTo("/p/a.txt", "/p/b.txt"));
    await Promise.all([changing, saving]);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ request: { path: "/p/b.txt", text: "edited" } });
    expect(target.buffer).toMatchObject({ path: "/p/b.txt", modified: false });
  });

  it("follow it when they were opened during the change", async () => {
    const { fake, context } = await withOpenFiles();
    await whileChangingOnDisk(fake.editor, ["/p/a.txt"], async () => {
      await findFile(context, "/p/a.txt");
      return movedTo("/p/a.txt", "/p/b.txt");
    });
    expect(openPaths(fake.editor)).toEqual(["/p/b.txt"]);
  });

  it("are each held once and asked for on their own when several paths change", async () => {
    const { fake } = await withOpenFiles("/p/a.txt", "/p/app/b.ts", "/p/app/c.ts", "/p/d.txt");
    const asked: string[] = [];
    await whileChangingOnDisk(fake.editor, ["/p/a.txt", "/p/app", "/p/app/b.ts"], async () => {
      return async (path) => {
        asked.push(path);
        return path === "/p/app/c.ts" ? { path } : { path: `/q${path.slice(2)}` };
      };
    });
    expect(asked.sort()).toEqual(["/p/a.txt", "/p/app/b.ts", "/p/app/c.ts"]);
    expect(openPaths(fake.editor)).toEqual(["/p/app/c.ts", "/p/d.txt", "/q/a.txt", "/q/app/b.ts"]);
  });

  it("take the place of a file still open there with nothing unsaved", async () => {
    const { fake } = await withOpenFiles("/p/a.txt", "/p/b.txt");
    const moved = fake.editor.bufferVisiting("/p/a.txt")!;
    await whileChangingOnDisk(fake.editor, ["/p/a.txt"], async () =>
      movedTo("/p/a.txt", "/p/b.txt"),
    );
    expect(fake.editor.buffers).toEqual([moved]);
    expect(moved.name).toBe("b.txt");
  });

  it("can be saved again after a change that failed", async () => {
    const { fake, server, context } = await withOpenFiles("/p/a.txt");
    const failing = whileChangingOnDisk(fake.editor, ["/p/a.txt"], () => {
      throw new Error("no line ran");
    });
    await expect(failing).rejects.toThrow("no line ran");
    server.answer("/api/files/write", () => ({ path: "/p/a.txt", modifiedMs: 2 }));
    const target = currentTextTarget(fake.editor);
    target.text.replaceAll("edited");
    await saveBuffer(context, target);
    expect(target.buffer.modified).toBe(false);
  });
});

describe("open files whose file is deleted", () => {
  const deleted = async (): Promise<WhereNow> => async () => "gone";

  it("close when nothing in them is unsaved", async () => {
    const { fake } = await withOpenFiles("/p/app/a.ts", "/p/b.txt", "/p/app/c.ts");
    await whileChangingOnDisk(fake.editor, ["/p/app"], deleted);
    expect(fake.editor.buffers.map(({ path }) => path)).toEqual(["/p/b.txt"]);
    expect(fake.editor.current?.path).toBe("/p/b.txt");
  });

  it("stay with their unsaved text, and Save writes the file as a new one", async () => {
    const { fake, server, context } = await withOpenFiles("/p/a.txt");
    server.answer("/api/files/write", () => ({ path: "/p/a.txt", modifiedMs: 2 }));
    const target = currentTextTarget(fake.editor);
    target.text.replaceAll("edited");
    await whileChangingOnDisk(fake.editor, ["/p/a.txt"], deleted);
    expect(target.buffer).toMatchObject({ path: "/p/a.txt", modified: true });
    await saveBuffer(context, target);
    expect(server.calls.at(-1)).toMatchObject({
      path: "/api/files/write",
      request: { path: "/p/a.txt", text: "edited", expectedModifiedMs: "absent" },
    });
  });

  it("keep their text over a reload after the edits are undone", async () => {
    const { fake } = await withOpenFiles("/p/a.txt");
    const { buffer, text } = currentTextTarget(fake.editor);
    const asOnDisk = text.text();
    text.replaceAll("edited");
    await whileChangingOnDisk(fake.editor, ["/p/a.txt"], deleted);
    text.replaceAll(asOnDisk);
    expect(buffer.modified).toBe(true);

    const kept = savedText(buffer);
    fake.editor.kill(buffer);
    const afterwards = createFakeMachine();
    afterwards.answer("/api/files/read", refuse("not-found", "It is gone."));
    const restored = await restoreText(fake.editor, afterwards.machine, kept);
    expect(textContentOf(restored!)!.text()).toBe(asOnDisk);
    expect(restored!.modified).toBe(true);
  });

  it("wait with a save under another name that was asked for meanwhile", async () => {
    const { fake, server, context } = await withOpenFiles("/p/a.txt");
    server.answer("/api/files/write", (request) => ({ ...(request as object), modifiedMs: 2 }));
    const target = currentTextTarget(fake.editor);
    target.text.replaceAll("edited");
    const gone = Promise.withResolvers<WhereNow>();
    const deleting = whileChangingOnDisk(fake.editor, ["/p/a.txt"], () => gone.promise);
    const saving = writeFile(context, target, "/p/b.txt");
    await new Promise((resolve) => setTimeout(resolve));
    const writes = () => server.calls.filter(({ path }) => path === "/api/files/write");
    expect(writes()).toEqual([]);
    gone.resolve(await deleted());
    await Promise.all([deleting, saving]);
    expect(writes()).toMatchObject([{ request: { path: "/p/b.txt", text: "edited" } }]);
    expect(target.buffer).toMatchObject({ path: "/p/b.txt", modified: false });
  });
});

describe("the open files at a path", () => {
  it("are the file itself and those under a folder, not those that only start alike", async () => {
    const { fake } = await withOpenFiles(
      "/p/app/main.ts",
      "/p/app/src/a.ts",
      "/p/app2/b.ts",
      "/p/app.md",
    );
    const names = (path: string) => openFilesAt(fake.editor, path).map(({ name }) => name);
    expect(names("/p/app").sort()).toEqual(["a.ts", "main.ts"]);
    expect(names("/p/app/main.ts")).toEqual(["main.ts"]);
    expect(names("/p/ap")).toEqual([]);
  });

  it("say whether they hold unsaved text", async () => {
    const { fake } = await withOpenFiles("/p/a.txt", "/p/b.txt");
    currentTextTarget(fake.editor).text.replaceAll("edited");
    expect(openFilesAt(fake.editor, "/p").sort((a, b) => (a.name < b.name ? -1 : 1))).toEqual([
      { name: "a.txt", hasUnsavedText: false, isBeingSaved: false },
      { name: "b.txt", hasUnsavedText: true, isBeingSaved: false },
    ]);
  });

  it("say that they are being saved until the question about it is answered", async () => {
    const { fake, server, context } = await withOpenFiles("/p/a.txt");
    const answered = Promise.withResolvers<null>();
    server.answer("/api/files/write", refuse("changed-on-disk", "It changed."));
    fake.lispFunctions.set("y-or-n-p", () => answered.promise);
    const target = currentTextTarget(fake.editor);
    target.text.replaceAll("edited");
    const saving = saveBuffer(context, target);
    await vi.waitFor(() => expect(server.calls.at(-1)?.path).toBe("/api/files/write"));
    expect(openFilesAt(fake.editor, "/p/a.txt")[0]?.isBeingSaved).toBe(true);
    answered.resolve(null);
    await saving;
    expect(openFilesAt(fake.editor, "/p/a.txt")[0]?.isBeingSaved).toBe(false);
  });
});

describe("a file being saved under another name", () => {
  it("says so until it is written", async () => {
    const { fake, server, context } = await withOpenFiles("/p/a.txt");
    const written = Promise.withResolvers<object>();
    server.answer("/api/files/write", () => written.promise);
    const saving = writeFile(context, currentTextTarget(fake.editor), "/p/b.txt");
    expect(openFilesAt(fake.editor, "/p/a.txt")[0]?.isBeingSaved).toBe(true);
    written.resolve({ path: "/p/b.txt", modifiedMs: 2 });
    await saving;
    expect(openFilesAt(fake.editor, "/p/b.txt")[0]?.isBeingSaved).toBe(false);
  });
});

describe("open-scratch", () => {
  it("shows one *scratch* buffer in lisp-mode with no file", async () => {
    const { fake } = setup();
    await scratchBuffer(fake.editor);
    await scratchBuffer(fake.editor);
    expect(fake.buffers).toHaveLength(1);
    expect(fake.editor.current).toMatchObject({ name: "*scratch*", mode: "lisp-mode" });
    expect(fake.editor.current!.path).toBeUndefined();
  });

  it("does not bring back *scratch* closed while its language loads", async () => {
    const { fake } = setup();
    const language = slowly(languageOfMode("lisp-mode"));
    const opening = scratchBuffer(fake.editor);
    await vi.waitFor(() => expect(fake.buffers).toHaveLength(1));
    fake.editor.kill(fake.buffers[0]!);
    language.loads();
    await opening;
    expect(fake.buffers).toEqual([]);
  });
});

import type { ExpectedOnDisk, FileContent, WrittenFile } from "../../../shared/protocol";
import type { Buffer, Editor } from "../kernel/contract";
import { isTruthy } from "../lisp/values";
import { MachineError, type MachineClient } from "../machine/client";
import { expandFileName } from "../files/file-paths";
import { homeFolderOf } from "../files/home-folder";
import { baseName, parentOf } from "../machine/paths";
import { languageOfPath } from "./languages";
import type { TextBuffer } from "./text-buffer.svelte";
import { createTextBuffer, loadLanguage } from "./text-buffers";
import { userError, type TextTarget } from "./target";

export interface FileContext {
  editor: Editor;
  machine: MachineClient;
}

export const scratchName = "*scratch*";

export async function findFile(context: FileContext, path: string): Promise<void> {
  const { editor } = context;
  const absolute = await resolvePath(context, path);
  if (showBufferVisiting(editor, absolute)) return;
  const file = await readFile(context, absolute);
  if (file === "directory") {
    await openDirectory(editor, absolute);
    return;
  }
  if (showBufferVisiting(editor, absolute)) return;
  const buffer = await createTextBuffer(editor, {
    path: absolute,
    text: file?.text ?? "",
    modifiedMs: file?.modifiedMs,
  });
  editor.show(buffer);
  if (!file) editor.message("(New file)");
  await editor.runHook("find-file-hook");
}

function showBufferVisiting(editor: Editor, path: string): boolean {
  const open = editor.bufferVisiting(path);
  if (open) editor.show(open);
  return open !== undefined;
}

export async function saveBuffer(context: FileContext, target: TextTarget): Promise<void> {
  await saveInTurn(target, "save", async (sameSaveFailed) =>
    sameSaveFailed ? "refused" : saveToItsFile(context, target),
  );
}

export async function writeFile(
  context: FileContext,
  target: TextTarget,
  path: string,
): Promise<void> {
  const directory = currentDirectory(context);
  await saveInTurn(target, "save as", async () =>
    saveToPath(context, target, await resolvePath(context, path, directory)),
  );
}

type SaveOutcome = "wrote" | "unchanged" | "refused";

interface SaveUnderWay {
  command: "save" | "save as";
  outcome: Promise<SaveOutcome>;
}

const savesUnderWay = new WeakMap<TextBuffer, SaveUnderWay>();

async function saveInTurn(
  { editor, text }: TextTarget,
  command: SaveUnderWay["command"],
  save: (sameSaveFailed: boolean) => Promise<SaveOutcome>,
): Promise<void> {
  const before = savesUnderWay.get(text);
  const outcome = before
    ? failed(before).then((hasFailed) => save(hasFailed && before.command === command))
    : save(false);
  const saving = { command, outcome };
  savesUnderWay.set(text, saving);
  const settled = await outcome.finally(() => {
    if (savesUnderWay.get(text) === saving) savesUnderWay.delete(text);
  });
  if (settled === "wrote") await editor.runHook("after-save-hook");
}

function failed({ outcome }: SaveUnderWay): Promise<boolean> {
  return outcome.then(
    (settled) => settled === "refused",
    () => true,
  );
}

async function saveToItsFile(context: FileContext, target: TextTarget): Promise<SaveOutcome> {
  const { editor, buffer, text } = target;
  if (!buffer.path) {
    const file = await editor.readParameter({
      name: "file",
      kind: "file",
      prompt: "File to save in: ",
    });
    return saveToPath(context, target, await resolvePath(context, String(file)));
  }
  if (!text.modified && text.modifiedMs !== undefined) {
    editor.message("(No changes need to be saved)");
    return "unchanged";
  }
  return writeChecked(context, target, buffer.path, text.modifiedMs ?? "absent");
}

async function saveToPath(
  context: FileContext,
  target: TextTarget,
  path: string,
): Promise<SaveOutcome> {
  const { buffer, text } = target;
  const expected = path === buffer.path ? (text.modifiedMs ?? "absent") : "absent";
  const outcome = await writeChecked(context, target, path, expected);
  if (outcome === "wrote" && path !== buffer.path) await visitPath(target, path);
  return outcome;
}

export async function revertBuffer(context: FileContext, target: TextTarget): Promise<void> {
  const { editor, buffer, text } = target;
  const path = buffer.path;
  if (!path) throw userError("Buffer does not seem to be associated with any file");
  if (text.modified && !(await confirm(editor, `Revert buffer from file ${path}? `))) return;
  const file = await readFile(context, path);
  if (file === "directory") throw userError(`${path} is a folder`);
  if (!file) throw userError(`File ${path} no longer exists`);
  text.replaceAll(file.text);
  text.markSaved(file.text, file.modifiedMs);
  editor.message(`Reverted ${baseName(path)}`);
}

export async function scratchBuffer(editor: Editor): Promise<void> {
  const existing = editor.bufferNamed(scratchName);
  const buffer =
    existing ??
    (await createTextBuffer(editor, { name: scratchName, mode: "lisp-mode", text: "" }));
  editor.show(buffer);
}

export async function readFile(
  context: FileContext,
  path: string,
): Promise<FileContent | "directory" | undefined> {
  try {
    return await context.machine.call("/api/files/read", { path });
  } catch (error) {
    if (!(error instanceof MachineError)) throw error;
    if (error.code === "is-a-directory") return "directory";
    if (error.code === "not-found") return undefined;
    if (error.code === "binary" || error.code === "too-large") throw userError(error.message);
    throw error;
  }
}

export async function resolvePath(
  context: FileContext,
  path: string,
  directory = currentDirectory(context),
): Promise<string> {
  const home = [path, directory].some(startsAtHome) ? await homeFolderOf(context.machine)() : "/";
  return expandFileName(path, directory, home);
}

function currentDirectory({ editor }: FileContext): string {
  return editor.current?.directory ?? "/";
}

function startsAtHome(path: string): boolean {
  return path === "~" || path.startsWith("~/");
}

async function writeChecked(
  context: FileContext,
  target: TextTarget,
  path: string,
  expected: ExpectedOnDisk,
): Promise<SaveOutcome> {
  const { editor, text } = target;
  const contents = text.fileText();
  const written = await writeOrAsk(context, path, contents, expected);
  if (!written) {
    editor.message("Not saved");
    return "refused";
  }
  text.markSaved(contents, written.modifiedMs);
  editor.message(`Wrote ${path}`);
  return "wrote";
}

async function writeOrAsk(
  context: FileContext,
  path: string,
  text: string,
  expected?: ExpectedOnDisk,
): Promise<WrittenFile | undefined> {
  const { editor, machine } = context;
  try {
    return await machine.call("/api/files/write", { path, text, expectedModifiedMs: expected });
  } catch (error) {
    if (!(error instanceof MachineError)) throw error;
    if (error.code === "not-found" && (await isMissing(machine, parentOf(path)))) {
      if (!(await makeFolderIfWanted(context, parentOf(path)))) return undefined;
      return writeOrAsk(context, path, text, expected);
    }
    if (error.code !== "changed-on-disk" && error.code !== "exists") throw error;
    const question =
      error.code === "exists"
        ? `File ${baseName(path)} exists; overwrite? `
        : `${baseName(path)} changed on disk; save anyway? `;
    if (!(await confirm(editor, question))) return undefined;
    return writeOrAsk(context, path, text);
  }
}

async function isMissing(machine: MachineClient, path: string): Promise<boolean> {
  try {
    await machine.call("/api/files/stat", { path });
    return false;
  } catch (error) {
    if (error instanceof MachineError && error.code === "not-found") return true;
    throw error;
  }
}

async function makeFolderIfWanted(
  { editor, machine }: FileContext,
  folder: string,
): Promise<boolean> {
  if (!(await confirm(editor, `Make missing folder ${folder}? `))) return false;
  await machine.call("/api/files/make-directory", { path: folder });
  return true;
}

async function visitPath({ editor, buffer, text }: TextTarget, path: string): Promise<void> {
  buffer.path = path;
  buffer.directory = parentOf(path);
  buffer.name = uniqueName(editor, buffer, baseName(path));
  const language = languageOfPath(path);
  buffer.mode = language.mode;
  await loadLanguage(text, language);
}

function uniqueName(editor: Editor, buffer: Buffer, name: string): string {
  let candidate = name;
  for (let index = 2; isTakenByAnother(editor, buffer, candidate); index++) {
    candidate = `${name}<${index}>`;
  }
  return candidate;
}

function isTakenByAnother(editor: Editor, buffer: Buffer, name: string): boolean {
  const owner = editor.bufferNamed(name);
  return owner !== undefined && owner !== buffer;
}

async function openDirectory(editor: Editor, path: string): Promise<void> {
  if (!editor.lisp.functionNamed("open-directory")) throw userError(`${path} is a folder`);
  await editor.lisp.call("open-directory", [path]);
}

async function confirm(editor: Editor, question: string): Promise<boolean> {
  return isTruthy(await editor.lisp.call("y-or-n-p", [question]));
}

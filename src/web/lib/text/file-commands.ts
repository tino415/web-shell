import type { ExpectedOnDisk, FileContent, WrittenFile } from "../../../shared/protocol";
import type { Buffer, Editor } from "../kernel/contract";
import { LispError } from "../lisp/contract";
import { printValue } from "../lisp/printer";
import { isTruthy, type LispValue } from "../lisp/values";
import { MachineError, type MachineClient } from "../machine/client";
import { resolvePathFrom } from "../files/resolve-path";
import { baseName, isInside, parentOf } from "../machine/paths";
import { languageOfPath } from "./languages";
import type { TextBuffer } from "./text-buffer.svelte";
import {
  createTextBuffer,
  loadLanguage,
  textContentOf,
  textKind,
  type TextBufferSpec,
} from "./text-buffers";
import { userError, type TextTarget } from "./target";

export interface FileContext {
  editor: Editor;
  machine: MachineClient;
}

export const scratchName = "*scratch*";

export async function findFile(context: FileContext, path: string): Promise<void> {
  const { editor } = context;
  const absolute = await resolvePath(context, path);
  const open = editor.bufferVisiting(absolute);
  if (open) return showFile(editor, open);
  const file = await readFile(context, absolute);
  if (file === "directory") {
    await openDirectory(editor, absolute);
    return;
  }
  const openedMeanwhile = editor.bufferVisiting(absolute);
  if (openedMeanwhile) return showFile(editor, openedMeanwhile);
  const buffer = await openInBuffer(editor, {
    path: absolute,
    text: file?.text ?? "",
    modifiedMs: file?.modifiedMs,
  });
  if (!buffer) return;
  if (!file) editor.message("(New file)");
  await showFile(editor, buffer);
}

const openedButNotShown = new WeakSet<Buffer>();

export async function openInBuffer(
  editor: Editor,
  file: TextBufferSpec & { path: string },
): Promise<Buffer | undefined> {
  const opening = createTextBuffer(editor, file);
  openedButNotShown.add(editor.bufferVisiting(file.path)!);
  const opened = await opening;
  return editor.bufferVisiting(file.path) ?? (isOpen(editor, opened) ? opened : undefined);
}

function isOpen(editor: Editor, buffer: Buffer): boolean {
  return editor.buffers.includes(buffer);
}

export async function showFile(editor: Editor, buffer: Buffer): Promise<void> {
  editor.show(buffer);
  if (openedButNotShown.delete(buffer)) await editor.runHook("find-file-hook");
}

export async function saveBuffer(context: FileContext, target: TextTarget): Promise<void> {
  requireTextOfAFile(target);
  await savedUnlessRefused(context, target);
}

export function requireTextOfAFile({ buffer }: TextTarget): void {
  if (buffer.kind !== textKind) throw userError("This buffer is not saved in a file");
}

export async function saveEachBuffer(
  context: FileContext,
  named: readonly LispValue[],
): Promise<void> {
  const { editor } = context;
  const changed = named.map((name) => openBuffer(editor, name)).filter(holdsUnsavedText);
  if (changed.length === 0) editor.message("(No changes need to be saved)");
  const failures: string[] = [];
  for (const buffer of changed) {
    if (!isOpen(editor, buffer)) continue;
    try {
      if (buffer.path === undefined) throw userError("it has no file");
      await saveBuffer(context, { editor, buffer, text: textContentOf(buffer)! });
    } catch (error) {
      if (isQuit(error) && failures.length === 0) throw error;
      if (isQuit(error)) break;
      failures.push(`${buffer.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length > 0) throw userError(`Not saved: ${failures.join("; ")}`);
}

function openBuffer(editor: Editor, named: LispValue): Buffer {
  const buffer = editor.buffers.find((open) => open === named || open.name === named);
  if (buffer === undefined) throw userError(`No buffer named ${printValue(named)}`);
  return buffer;
}

function isQuit(error: unknown): boolean {
  return error instanceof LispError && error.condition === "quit";
}

export async function savedUnlessRefused(
  context: FileContext,
  target: TextTarget,
): Promise<boolean> {
  const outcome = await saveInTurn(target, "save", async (sameCommandFailed) =>
    sameCommandFailed ? "refused" : saveToItsFile(context, target),
  );
  return outcome !== "refused";
}

export async function writeFile(
  context: FileContext,
  target: TextTarget,
  path: string,
): Promise<void> {
  requireTextOfAFile(target);
  const directory = currentDirectory(context);
  await saveInTurn(target, "save as", async () =>
    saveToPath(context, target, await resolvePath(context, path, directory)),
  );
}

type FileOutcome = "wrote" | "overwrote" | "reverted" | "unchanged" | "refused";

interface CommandUnderWay {
  command: "save" | "save as" | "revert" | "change on disk";
  outcome: Promise<FileOutcome>;
}

const commandsUnderWay = new WeakMap<TextBuffer, CommandUnderWay>();

async function saveInTurn(
  target: TextTarget,
  command: "save" | "save as",
  save: (sameCommandFailed: boolean) => Promise<FileOutcome>,
): Promise<FileOutcome> {
  const outcome = await inTurn(target.text, command, save);
  if (hasWritten(outcome)) await target.editor.runHook("after-save-hook", target.buffer);
  return outcome;
}

function hasWritten(outcome: FileOutcome): boolean {
  return outcome === "wrote" || outcome === "overwrote";
}

async function inTurn(
  text: TextBuffer,
  command: CommandUnderWay["command"],
  run: (sameCommandFailed: boolean) => Promise<FileOutcome>,
): Promise<FileOutcome> {
  const before = commandsUnderWay.get(text);
  const outcome = before
    ? failed(before).then((hasFailed) => run(hasFailed && before.command === command))
    : run(false);
  const running = { command, outcome };
  commandsUnderWay.set(text, running);
  return outcome.finally(() => {
    if (commandsUnderWay.get(text) === running) commandsUnderWay.delete(text);
  });
}

function failed({ outcome }: CommandUnderWay): Promise<boolean> {
  return outcome.then(
    (settled) => settled === "refused",
    () => true,
  );
}

async function saveToItsFile(context: FileContext, target: TextTarget): Promise<FileOutcome> {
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
): Promise<FileOutcome> {
  const { editor, buffer, text } = target;
  if (path === buffer.path) {
    return writeChecked(context, target, path, text.modifiedMs ?? "absent");
  }
  const unsaved = buffersVisiting(editor, path).find(hasUnsavedText);
  if (unsaved) {
    throw userError(`${unsaved.name} is open with unsaved changes; save or close it first`);
  }
  const outcome = await writeChecked(context, target, path, "absent");
  if (!hasWritten(outcome)) return outcome;
  if (outcome === "wrote") markTextsGoneFromDisk(editor, path, text.savedText());
  if (editor.buffers.includes(buffer)) closeOthersWithNothingUnsaved(editor, path, buffer);
  await visitPath(target, path);
  return outcome;
}

function markTextsGoneFromDisk(editor: Editor, path: string, onDisk: string): void {
  for (const text of buffersVisiting(editor, path).map(textContentOf)) {
    if (text?.modifiedMs !== undefined) text.markSaved(onDisk, text.modifiedMs);
  }
}

function closeOthersWithNothingUnsaved(editor: Editor, path: string, saved: Buffer): void {
  for (const other of buffersVisiting(editor, path)) {
    if (!hasUnsavedText(other)) replaceBuffer(editor, other, saved);
  }
}

function buffersVisiting(editor: Editor, path: string): Buffer[] {
  return editor.buffers.filter((buffer) => buffer.path === path);
}

function holdsUnsavedText(buffer: Buffer): boolean {
  return textContentOf(buffer) !== undefined && hasUnsavedText(buffer);
}

function hasUnsavedText(buffer: Buffer): boolean {
  return buffer.modified || textContentOf(buffer)?.modified === true;
}

function replaceBuffer(editor: Editor, replaced: Buffer, by: Buffer): void {
  if (editor.current === replaced) editor.show(by);
  editor.kill(replaced);
}

export async function revertBuffer(context: FileContext, target: TextTarget): Promise<void> {
  await inTurn(target.text, "revert", async (sameCommandFailed) =>
    sameCommandFailed ? "refused" : revertToItsFile(context, target),
  );
}

async function revertToItsFile(context: FileContext, target: TextTarget): Promise<FileOutcome> {
  const { editor, buffer, text } = target;
  const path = buffer.path;
  if (!path) throw userError("Buffer does not seem to be associated with any file");
  const file = await readFile(context, path);
  if (file === "directory") throw userError(`${path} is a folder`);
  if (!file) throw userError(`File ${path} no longer exists`);
  if (text.modified && !(await confirm(editor, `Revert buffer from file ${path}? `)))
    return "refused";
  text.replaceAll(file.text);
  text.markSaved(file.text, file.modifiedMs);
  editor.message(`Reverted ${baseName(path)}`);
  return "reverted";
}

export interface OpenFile {
  name: string;
  hasUnsavedText: boolean;
  isBeingSaved: boolean;
}

export function openFilesAt(editor: Editor, path: string): OpenFile[] {
  return buffersAt(editor, [path]).map((buffer) => ({
    name: buffer.name,
    hasUnsavedText: hasUnsavedText(buffer),
    isBeingSaved: commandsUnderWay.has(textContentOf(buffer)!),
  }));
}

export type WhereNow = (path: string) => Promise<{ path: string } | "gone">;

export async function whileChangingOnDisk(
  editor: Editor,
  paths: readonly string[],
  change: () => Promise<WhereNow>,
): Promise<void> {
  const { promise: isDone, resolve: done } = Promise.withResolvers<void>();
  try {
    await Promise.all(buffersAt(editor, paths).map((buffer) => turnUntil(isDone, buffer)));
    const whereNow = await change();
    for (const buffer of buffersAt(editor, paths)) await followItsFile(editor, buffer, whereNow);
  } finally {
    done();
  }
}

function turnUntil(isDone: Promise<void>, buffer: Buffer): Promise<void> {
  return new Promise((hasBegun) => {
    void inTurn(textContentOf(buffer)!, "change on disk", async () => {
      hasBegun();
      await isDone;
      return "unchanged";
    });
  });
}

async function followItsFile(editor: Editor, buffer: Buffer, whereNow: WhereNow): Promise<void> {
  const now = await whereNow(buffer.path!);
  if (!isOpen(editor, buffer)) return;
  if (now === "gone") return letGoOfItsFile(editor, buffer);
  const { path } = now;
  if (path === buffer.path) return;
  closeOthersWithNothingUnsaved(editor, path, buffer);
  await visitPath({ editor, buffer, text: textContentOf(buffer)! }, path);
}

function letGoOfItsFile(editor: Editor, buffer: Buffer): void {
  if (hasUnsavedText(buffer)) textContentOf(buffer)!.markSaved("", undefined);
  else editor.kill(buffer);
}

function buffersAt(editor: Editor, paths: readonly string[]): Buffer[] {
  return editor.buffers.filter(
    (buffer) =>
      textContentOf(buffer) && paths.some((path) => buffer.path && isInside(buffer.path, path)),
  );
}

export async function scratchBuffer(editor: Editor): Promise<void> {
  const existing = editor.bufferNamed(scratchName);
  const buffer =
    existing ??
    (await createTextBuffer(editor, { name: scratchName, mode: "lisp-mode", text: "" }));
  if (isOpen(editor, buffer)) editor.show(buffer);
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

export function resolvePath(
  context: FileContext,
  path: string,
  directory = currentDirectory(context),
): Promise<string> {
  return resolvePathFrom(context.machine, directory, path);
}

function currentDirectory({ editor }: FileContext): string {
  return editor.current?.directory ?? "~";
}

async function writeChecked(
  context: FileContext,
  target: TextTarget,
  path: string,
  expected: ExpectedOnDisk,
): Promise<FileOutcome> {
  const { editor, text } = target;
  const contents = text.fileText();
  const written = await writeOrAsk(context, path, contents, expected);
  if (!written) {
    editor.message("Not saved");
    return "refused";
  }
  text.markSaved(contents, written.modifiedMs);
  editor.message(`Wrote ${path}`);
  return written.hasOverwritten ? "overwrote" : "wrote";
}

interface AnsweredWrite extends WrittenFile {
  hasOverwritten: boolean;
}

async function writeOrAsk(
  context: FileContext,
  path: string,
  text: string,
  expected?: ExpectedOnDisk,
): Promise<AnsweredWrite | undefined> {
  const { editor, machine } = context;
  try {
    const request = { path, text, expectedModifiedMs: expected };
    const written = await machine.call("/api/files/write", request);
    return { ...written, hasOverwritten: expected === undefined };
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
  const keepsItsName = buffer.path && baseName(buffer.path) === baseName(path);
  buffer.path = path;
  buffer.directory = parentOf(path);
  buffer.name = uniqueName(editor, buffer, baseName(path));
  if (keepsItsName) return;
  const language = languageOfPath(path);
  buffer.mode = language.mode;
  buffer.view = "text";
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
  if (!editor.lisp.functionNamed("open-folder")) throw userError(`${path} is a folder`);
  await editor.lisp.call("open-folder", [path]);
}

async function confirm(editor: Editor, question: string): Promise<boolean> {
  return isTruthy(await editor.lisp.call("y-or-n-p", [question]));
}

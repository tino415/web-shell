import type { Connection } from "../connection/connection";
import type { FolderToOpen } from "../files/folder-to-open";
import type { FilesToManage } from "../files/files-to-manage";
import { resolvePathFrom } from "../files/resolve-path";
import { completionFrom, type Candidate, type Editor, type Feature } from "../kernel";
import { wrongType } from "../kernel/natives/arguments";
import { yOrNo } from "../kernel/parameter-readers";
import type { LineSender } from "../kernel/ran-log";
import { LispError, type NativeFunction, type Parameter } from "../lisp/contract";
import { errorWithMessage } from "../lisp/errors";
import { arrayToList, type LispValue } from "../lisp/values";
import { placeOf, socketMachine } from "../machine/socket-machine";
import { notificationChoices, type NotificationChoice } from "../notifications/notification-choice";
import { slideLists, type SlideList } from "../picker/slide-list";
import { textSizes, type TextSize } from "../terminal/text-size";
import type { TargetSummary } from "../../../shared/machine";
import { lineWithWords, takesWords } from "./line-with-words";
import { machineStatus } from "./machine-status";
import type { UnsavedText } from "./saved-buffers";
import { isSessionBuffer, SessionBuffers } from "./session-buffers";
import shellSource from "./shell.lisp?raw";
import { linesPrintedBy } from "./shell-lines";
import { readyUnderBuffers, type ShellState } from "./shell-state.svelte";

export interface ShellFeatureOptions {
  shell: ShellState;
  connection: Pick<Connection, "request" | "currentStatus">;
  onInstalled(buffers: SessionBuffers): void;
  onTextSize(size: TextSize): void;
  onSlideList(list: SlideList): void;
  onNotifications(choice: NotificationChoice): Promise<string | undefined>;
  onOpenFolder(folder: FolderToOpen): void;
  onManageFiles(wanted: FilesToManage): void;
  onOpenSettings(): void;
  onRunLine(line: string): void;
  onInsertLine(line: string): void;
  fileEditorLoaded(): Promise<boolean>;
  onLogOut(): Promise<void>;
  unsavedInBrowser(): UnsavedText[];
}

export const editorDidNotLoad =
  "The editor did not load, so files open to read only. Reload to try again.";

export const serverIsUnreachable = "The server cannot be reached. Try again once it is.";

export function shellFeature(options: ShellFeatureOptions): Feature {
  return {
    name: "shell",
    install: async (editor) => {
      const buffers = new SessionBuffers(editor, options.shell);
      for (const command of shellCommands(editor, buffers, options)) {
        editor.lisp.defineFunction({ category: "Shell", ...command, interactive: true });
      }
      for (const shellFunction of shellFunctions(editor, options)) {
        editor.lisp.defineFunction({ category: "Shell", ...shellFunction });
      }
      await editor.load(shellSource, "shell.lisp");
      options.onInstalled(buffers);
    },
  };
}

function shellCommands(
  editor: Editor,
  buffers: SessionBuffers,
  options: ShellFeatureOptions,
): NativeFunction[] {
  const { shell, onTextSize, onSlideList, onOpenSettings, onLogOut, unsavedInBrowser } = options;
  return [
    {
      name: "shell",
      label: "New session",
      doc: "Open a new session on MACHINE, by default the one picked from the list.",
      parameters: [{ name: "machine", kind: "string", optional: true }],
      run: async (machine = null) => {
        const target = machineNamed(shell, machine ?? (await readMachine(editor, shell)));
        if (shell.startingOn.has(target.id))
          throw new LispError("user-error", `A session on ${target.label} is starting already.`);
        const sessionBefore = shell.sessionId;
        const shownBefore = editor.current;
        if (!(await shell.startSession(target.id))) throw notStarted(shell, target);
        buffers.keepInStep();
        if (shell.sessionId === sessionBefore) return;
        if (editor.current === shownBefore) buffers.showSession();
        if (!isSessionBuffer(editor.current)) editor.message(readyUnderBuffers(target));
      },
    },
    {
      name: "open-directory",
      label: "Open a folder",
      category: "Files",
      doc: "Show the folder PATH in Files, by default the one of the buffer on screen.",
      parameters: [{ name: "path", kind: "directory", optional: true }],
      run: async (path = null) => {
        options.onOpenFolder(
          path === null
            ? await folderOnScreen(editor, options)
            : await folderNamed(String(path), editor, options),
        );
      },
    },
    {
      name: "manage-files",
      label: "Manage files",
      category: "Files",
      doc: "Fill the screen with the folder PATH and change several entries at once, by default in the folder shown there last.",
      parameters: [{ name: "path", kind: "directory", optional: true }],
      run: async (path = null) => options.onManageFiles(await filesToManage(path, editor, options)),
    },
    openedOnceLoaded(editor, options, {
      name: "find-file",
      label: "Open",
      doc: "Open FILE in a buffer.",
      parameters: [{ name: "file", kind: "file", optional: true }],
    }),
    openedOnceLoaded(editor, options, {
      name: "scratch-buffer",
      label: "Scratch",
      doc: "Show the *scratch* buffer.",
      parameters: [],
    }),
    openedOnceLoaded(editor, options, {
      name: "edit-init-file",
      label: "Init file",
      doc: "Open the file with your own commands.",
      parameters: [],
    }),
    {
      name: "machines-and-settings",
      label: "Machines and settings",
      doc: "Show the sessions, the machines and the settings of this device.",
      parameters: [],
      run: () => onOpenSettings(),
    },
    {
      name: "set-text-size",
      label: "Text size",
      doc: "Show the output and the command line in SIZE.",
      parameters: [
        { name: "size", kind: "choice", prompt: "Text size: ", choices: textSizes.map(String) },
      ],
      run: (size) => onTextSize(oneOf(textSizes, size, "text size")),
    },
    {
      name: "set-slide-list",
      label: "Slide list",
      doc: "Slide through LIST: all the names, or only what fits the screen.",
      parameters: [{ name: "list", kind: "choice", prompt: "Slide list: ", choices: slideLists }],
      run: (list) => onSlideList(oneOf(slideLists, list, "slide list")),
    },
    {
      name: "set-notifications",
      label: "Notifications",
      doc: "Send a notification to this device when a long command ends: CHOICE is on or off.",
      parameters: [
        {
          name: "choice",
          kind: "choice",
          prompt: "Notifications: ",
          choices: notificationChoices,
        },
      ],
      run: async (choice) => {
        if (editor.loading)
          throw refused("Notifications wait until the init file has loaded. Quit stops it.");
        const failure = await options.onNotifications(
          oneOf(notificationChoices, choice, "choice for notifications"),
        );
        if (failure !== undefined) throw refused(failure);
      },
    },
    {
      name: "log-out",
      label: "Log out",
      doc: "End the login on this device.",
      parameters: [],
      run: async () => {
        if (editor.loading)
          throw refused("Log out waits until the init file has loaded. Quit stops it.");
        const doubt = doubtAboutLoggingOut(editor, unsavedInBrowser());
        if (doubt === undefined || (await yOrNo(editor, doubt))) await onLogOut();
      },
    },
  ];
}

function shellFunctions(editor: Editor, options: ShellFeatureOptions): NativeFunction[] {
  const lineFrom = (sender: LineSender, given: LispValue[]) => {
    const line = lineForTheShell(editor, options.shell, given);
    editor.ranLog.sent(sender, line);
    return line;
  };
  const parameters: Parameter[] = [
    { name: "line", kind: "string" },
    { name: "words", kind: "expression", rest: true },
  ];
  return [
    {
      name: "shell-run",
      doc: "Run LINE in the shell used last, as if typed there, with each of WORDS quoted behind it.",
      parameters,
      run: (...given) => options.onRunLine(lineFrom("shell-run", given)),
    },
    {
      name: "shell-insert",
      doc: "Put LINE, with each of WORDS quoted behind it, on the command line without running it.",
      parameters,
      run: (...given) => options.onInsertLine(lineFrom("shell-insert", given)),
    },
    {
      name: "shell-lines",
      doc: "Return the lines LINE prints, run in the folder of the shell used last, with each of WORDS quoted behind it.",
      parameters,
      run: async (...given) =>
        arrayToList(await linesOfTheShell(editor, options, lineFrom("shell-lines", given))),
    },
  ];
}

async function linesOfTheShell(
  editor: Editor,
  { shell, connection }: ShellFeatureOptions,
  line: string,
): Promise<string[]> {
  const sessionId = shell.sessionId!;
  const lines = await editor.lisp.waitOrQuit(linesPrintedBy(connection, sessionId, line));
  if (shell.sessionId !== sessionId)
    throw errorWithMessage("error", `The shell in use changed while ${line} ran`);
  return lines;
}

function lineForTheShell(editor: Editor, shell: ShellState, given: LispValue[]): string {
  if (editor.loading) throw refused("Nothing runs in a shell while the init file loads.");
  if (!shell.isConnected) throw refused(serverIsUnreachable);
  if (!shell.session)
    throw refused("No shell is in use. Open one with New shell or under Buffers.");
  const [line = "", ...words] = given.map(textOrNumber);
  if (words.length > 0 && !takesWords(line))
    throw refused("The line takes no words: it ends in an open quote, an operator or a comment.");
  return lineWithWords(line, words);
}

function textOrNumber(value: LispValue): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  throw wrongType("stringp", value);
}

function refused(why: string): LispError {
  return new LispError("user-error", why);
}

function openedOnceLoaded(
  editor: Editor,
  { fileEditorLoaded }: ShellFeatureOptions,
  command: Pick<NativeFunction, "name" | "label" | "doc" | "parameters">,
): NativeFunction {
  return {
    ...command,
    category: "Files",
    run: async (file = null) => {
      const run = editor.ranLog.latestRunOf(command.name);
      if (!(await fileEditorLoaded())) throw errorWithMessage("error", editorDidNotLoad);
      await editor.continueCommand(run, command.name, file === null ? undefined : [file]);
    },
  };
}

async function filesToManage(
  path: LispValue,
  editor: Editor,
  options: ShellFeatureOptions,
): Promise<FilesToManage> {
  if (path === null) {
    const { targetId, path: folder } = await folderOnScreen(editor, options);
    return { show: "whatIsThere", targetId, folderWhenThereIsNone: folder };
  }
  const { targetId, path: folder } = await folderNamed(String(path), editor, options);
  return { show: "thisFolder", targetId, path: folder };
}

async function folderOnScreen(editor: Editor, options: ShellFeatureOptions): Promise<FolderToOpen> {
  const { session } = options.shell;
  if (session && isSessionBuffer(editor.current)) {
    return { targetId: session.targetId, path: session.cwd, followsSession: true };
  }
  return folderNamed(".", editor, options);
}

async function folderNamed(
  path: string,
  editor: Editor,
  { shell, connection }: ShellFeatureOptions,
): Promise<FolderToOpen> {
  const machines = { connection, targets: () => shell.targets };
  const directory = editor.current?.directory ?? "~";
  const folder = await resolvePathFrom(socketMachine(machines), directory, path);
  return { ...placeOf(machines, folder), followsSession: false };
}

function doubtAboutLoggingOut(
  { buffers }: Editor,
  inBrowser: readonly UnsavedText[],
): string | undefined {
  const open = buffers.filter((buffer) => buffer.modified);
  const onlyInBrowser = inBrowser.filter(({ name, path }) =>
    path === undefined
      ? !buffers.some((buffer) => buffer.name === name)
      : !open.some((buffer) => buffer.path === path),
  );
  const names = [...open, ...onlyInBrowser].map(({ name }) => name);
  if (names.length === 0) return undefined;
  const what = names.length === 1 ? `${names[0]} is` : `${names.length} buffers are`;
  return `${what} not saved; log out and lose the changes? `;
}

async function readMachine(editor: Editor, shell: ShellState): Promise<string> {
  const [first, second] = shell.targets;
  if (!first) throw new LispError("user-error", noMachine(shell));
  if (!second) return first.id;
  return editor.minibuffer.read({
    prompt: "New session on: ",
    completion: completionFrom(shell.targets.map((target) => candidateOf(target, shell.targets))),
    requireMatch: true,
  });
}

function noMachine({ isConnected }: ShellState): string {
  return isConnected ? "The server has no machine to run commands on." : serverIsUnreachable;
}

function candidateOf(target: TargetSummary, all: readonly TargetSummary[]): Candidate {
  const others = all.filter(({ id }) => id !== target.id);
  const isAmbiguous = others.some(({ id, label }) => [id, label].includes(target.label));
  return {
    value: isAmbiguous ? target.id : target.label,
    label: target.label,
    detail: [isAmbiguous && target.id, machineStatus(target).words].filter(Boolean).join(" · "),
  };
}

function machineNamed(shell: ShellState, machine: LispValue): TargetSummary {
  const target =
    shell.targets.find(({ id }) => id === machine) ??
    shell.targets.find(({ label }) => label === machine);
  if (target) return target;
  throw new LispError("user-error", `No machine named ${String(machine)}`);
}

function notStarted(shell: ShellState, { id, label }: TargetSummary): LispError {
  const reason = shell.startFailures.get(id) ?? "unknown reason";
  return new LispError("user-error", `Could not start a session on ${label}: ${reason}`);
}

function oneOf<T extends string | number>(
  choices: readonly T[],
  value: LispValue | undefined,
  what: string,
): T {
  const choice = choices.find((known) => String(known) === String(value));
  if (choice !== undefined) return choice;
  throw new LispError("user-error", `No ${what} ${String(value)}`);
}

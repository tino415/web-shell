import type { Connection } from "../connection/connection";
import type { FolderToOpen } from "../files/folder-to-open";
import type { FilesToManage } from "../files/files-to-manage";
import { resolvePathFrom } from "../files/resolve-path";
import { completionFrom, type Buffer, type Candidate, type Editor, type Feature } from "../kernel";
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
import { lineRunByteLimit, lineRunTimeLimitMs } from "../../../shared/line-run";
import type { TargetSummary } from "../../../shared/machine";
import { lineRunOn, type FinishedRun } from "./line-run";
import { lineWithWords, takesWords } from "./line-with-words";
import { machineStatus } from "./machine-status";
import { lineKeptFor, lineRanIn, type RanLine, type ShownOutput } from "./ran-line";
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
  onShowOutput(shown: ShownOutput, shownBefore: Buffer | undefined): Promise<void>;
  fileEditorLoaded(): Promise<boolean>;
  onLogOut(): Promise<void>;
  unsavedInBrowser(): UnsavedText[];
}

export const editorDidNotLoad =
  "The editor did not load, so files open to read only. Reload to try again.";

const outputCannotBeShown =
  "The editor did not load, so what a line prints cannot be shown. Reload to try again.";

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
      name: "start-shell",
      doc: "Start a shell on MACHINE, by default the one picked from the list.",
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
      name: "open-folder",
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
      category: "Files",
      doc: "Fill the screen with the folder PATH and change several entries at once, by default in the folder shown there last.",
      parameters: [{ name: "path", kind: "directory", optional: true }],
      run: async (path = null) => options.onManageFiles(await filesToManage(path, editor, options)),
    },
    openedOnceLoaded(editor, options, {
      name: "open-file",
      doc: "Open FILE in a buffer.",
      parameters: [{ name: "file", kind: "file", optional: true }],
    }),
    openedOnceLoaded(editor, options, {
      name: "open-scratch",
      doc: "Show the *scratch* buffer.",
      parameters: [],
    }),
    openedOnceLoaded(editor, options, {
      name: "open-init-file",
      doc: "Open the file with your own commands.",
      parameters: [],
    }),
    {
      name: "show-machines-and-settings",
      doc: "Show the sessions, the machines and the settings of this device.",
      parameters: [],
      run: () => onOpenSettings(),
    },
    {
      name: "set-text-size",
      doc: "Show the output and the command line in SIZE.",
      parameters: [
        { name: "size", kind: "choice", prompt: "Text size: ", choices: textSizes.map(String) },
      ],
      run: (size) => onTextSize(oneOf(textSizes, size, "text size")),
    },
    {
      name: "set-slide-list",
      doc: "Slide through LIST: all the names, or only what fits the screen.",
      parameters: [{ name: "list", kind: "choice", prompt: "Slide list: ", choices: slideLists }],
      run: (list) => onSlideList(oneOf(slideLists, list, "slide list")),
    },
    {
      name: "set-notifications",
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
    const line = lineOfLisp(sender, editor, options.shell, given);
    editor.ranLog.sent(sender, line);
    return line;
  };
  const words: Parameter = { name: "words", kind: "expression", rest: true };
  const parameters: Parameter[] = [{ name: "line", kind: "string" }, words];
  return [
    {
      name: "shell-run",
      doc: "Run LINE on its own in the folder of the buffer on screen, with each of WORDS quoted behind it, and show what it prints in a buffer of its own.",
      parameters: [{ name: "line", kind: "string", prompt: "Run: " }, words],
      interactive: true,
      run: async (...given) => {
        const shownBefore = editor.current;
        const line = lineOfLisp("shell-run", editor, options.shell, given);
        if (line.trim() === "") throw refused("There is no line to run.");
        const { targetId, path } = await editor.lisp.waitOrQuit(folderOnScreen(editor, options));
        await runOnItsOwn(editor, options, { line, targetId, path }, shownBefore);
      },
    },
    {
      name: "run-again",
      doc: "Run the line of this buffer again, on its machine and in its folder.",
      parameters: [],
      interactive: true,
      run: async () => {
        const ran = lineRanIn(editor.current);
        requireThatLinesRun(editor, options.shell);
        await runOnItsOwn(editor, options, ran, editor.current);
      },
    },
    {
      name: "shell-send",
      doc: "Run LINE in the shell used last, as if typed there, with each of WORDS quoted behind it.",
      parameters,
      run: (...given) => options.onRunLine(lineFrom("shell-send", given)),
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

async function runOnItsOwn(
  editor: Editor,
  options: ShellFeatureOptions,
  ran: RanLine,
  shownBefore: Buffer | undefined,
): Promise<void> {
  if (!(await editor.lisp.waitOrQuit(options.fileEditorLoaded())))
    throw errorWithMessage("error", outputCannotBeShown);
  editor.ranLog.sent("shell-run", ran.line);
  const run = await editor.lisp.waitOrQuit(lineRunOn(options.connection, ran));
  await options.onShowOutput({ ...ran, text: run.output }, shownBefore);
  sayHowItEnded(editor, ran.line, run);
}

function sayHowItEnded(editor: Editor, line: string, { output, end }: FinishedRun): void {
  if (end.how === "stoppedAtTheTimeLimit")
    throw errorWithMessage(
      "error",
      `No end within ${lineRunTimeLimitMs / 1000} seconds for ${line}. A line that runs longer belongs in a shell.`,
    );
  if (end.how === "cut")
    return editor.message(`Only the first ${lineRunByteLimit / 1000} kB from ${line}`);
  if (output === "" && end.exitCode !== 0)
    return editor.message(`Nothing printed and status ${end.exitCode} from ${line}`);
  if (end.exitCode !== 0) return editor.message(`Status ${end.exitCode} from ${line}`);
  if (output === "") editor.message(`Nothing printed by ${line}`);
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

function lineOfLisp(
  sender: LineSender,
  editor: Editor,
  shell: ShellState,
  given: LispValue[],
): string {
  requireThatLinesRun(editor, shell);
  if (sender !== "shell-run" && !shell.session) throw refused(whyItNeedsAShell(sender));
  const [line = "", ...words] = given.map(textOrNumber);
  if (words.length > 0 && !takesWords(line))
    throw refused("The line takes no words: it ends in an open quote, an operator or a comment.");
  return lineWithWords(line, words);
}

function requireThatLinesRun(editor: Editor, shell: ShellState): void {
  if (editor.loading) throw refused("No line runs while the init file loads.");
  if (!shell.isConnected) throw refused(serverIsUnreachable);
}

type SenderToAShell = Exclude<LineSender, "shell-run">;

const whatItDoesInAShell: Record<SenderToAShell, string> = {
  "shell-send": "runs its line in a shell",
  "shell-insert": "puts its line on the command line of a shell",
  "shell-lines": "runs its line in the folder of a shell",
};

function whyItNeedsAShell(sender: SenderToAShell): string {
  return `${sender} ${whatItDoesInAShell[sender]}, and no shell is in use. Start shell opens one, and Show buffers lists those that run.`;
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
  command: Pick<NativeFunction, "name" | "doc" | "parameters">,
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
  const ran = lineKeptFor(editor.current);
  if (ran) return { targetId: ran.targetId, path: ran.path, followsSession: false };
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
    prompt: "Start shell on: ",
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

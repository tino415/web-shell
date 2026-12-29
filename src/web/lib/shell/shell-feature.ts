import { completionFrom, type Candidate, type Editor, type Feature } from "../kernel";
import { yOrNo } from "../kernel/parameter-readers";
import { LispError, type NativeFunction } from "../lisp/contract";
import type { LispValue } from "../lisp/values";
import { slideLists, type SlideList } from "../picker/slide-list";
import { textSizes, type TextSize } from "../terminal/text-size";
import type { TargetSummary } from "../../../shared/machine";
import { machineStatus } from "./machine-status";
import type { UnsavedText } from "./saved-buffers";
import { isSessionBuffer, SessionBuffers } from "./session-buffers";
import shellSource from "./shell.lisp?raw";
import type { ShellState } from "./shell-state.svelte";

export interface ShellFeatureOptions {
  shell: ShellState;
  onInstalled(buffers: SessionBuffers): void;
  onTextSize(size: TextSize): void;
  onSlideList(list: SlideList): void;
  onLogOut(): Promise<void>;
  unsavedInBrowser(): UnsavedText[];
}

export function shellFeature(options: ShellFeatureOptions): Feature {
  return {
    name: "shell",
    install: async (editor) => {
      const buffers = new SessionBuffers(editor, options.shell);
      for (const command of shellCommands(editor, buffers, options)) {
        editor.lisp.defineFunction({ ...command, interactive: true, category: "Shell" });
      }
      await editor.load(shellSource, "shell.lisp");
      options.onInstalled(buffers);
    },
  };
}

function shellCommands(
  editor: Editor,
  buffers: SessionBuffers,
  { shell, onTextSize, onSlideList, onLogOut, unsavedInBrowser }: ShellFeatureOptions,
): NativeFunction[] {
  return [
    {
      name: "shell",
      label: "New session",
      doc: "Open a new session on MACHINE, by default the one picked from the list.",
      parameters: [{ name: "machine", kind: "string", optional: true }],
      run: async (machine = null) => {
        const target = machineNamed(shell, machine ?? (await readMachine(editor, shell)));
        const sessionBefore = shell.sessionId;
        const shownBefore = editor.current;
        if (!(await shell.startSession(target.id))) throw notStarted(shell, target);
        buffers.keepInStep();
        const stayedHere = editor.current === shownBefore;
        if (stayedHere && shell.sessionId !== sessionBefore) buffers.showSession();
      },
    },
    {
      name: "kill-session",
      label: "Close session",
      doc: "Close the session on screen, asking first when a program runs in it.",
      parameters: [],
      run: async () => {
        const buffer = editor.current;
        if (buffer === undefined || !isSessionBuffer(buffer))
          throw new LispError("user-error", "No session is on screen");
        const doubt = doubtAboutClosing(shell);
        if (doubt !== undefined && !(await yOrNo(editor, doubt))) return;
        editor.kill(buffer);
      },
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
      name: "log-out",
      label: "Log out",
      doc: "End the login on this device.",
      parameters: [],
      run: async () => {
        const doubt = doubtAboutLoggingOut(editor, unsavedInBrowser());
        if (doubt === undefined || (await yOrNo(editor, doubt))) await onLogOut();
      },
    },
  ];
}

function doubtAboutClosing({ blocks }: ShellState): string | undefined {
  if (blocks.running.length > 0) return "A program is running; close the session anyway? ";
  return blocks.isListed ? undefined : "The session is still loading; close it anyway? ";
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

function readMachine(editor: Editor, shell: ShellState): Promise<string> {
  return editor.minibuffer.read({
    prompt: "New session on: ",
    completion: completionFrom(shell.targets.map((target) => candidateOf(target, shell.targets))),
    requireMatch: true,
  });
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

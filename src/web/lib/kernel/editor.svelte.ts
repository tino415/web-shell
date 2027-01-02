import { LispError, type Interpreter, type Parameter, type ParameterKind } from "../lisp/contract";
import { printValue } from "../lisp/printer";
import { createInterpreter } from "../lisp/interpreter";
import { shownNameIn } from "../lisp/shown-name";
import {
  intern,
  isLispFunction,
  listToArray,
  LispSymbol,
  type LispFunction,
  type LispValue,
} from "../lisp/values";
import { BufferList } from "./buffer-list.svelte";
import type {
  Buffer,
  BufferKind,
  BufferSpec,
  Editor,
  EditorOptions,
  KillRing,
  LoadFailure,
  Mode,
  ModeSpec,
  QuestionOfKind,
  TouchButton,
} from "./contract";
import { EchoArea } from "./echo-area.svelte";
import { failureOf, loadFailureOf, type Failure } from "./failures";
import { currentNameOf } from "./former-names";
import { KeyInput } from "./key-reader.svelte";
import { lookupKey, whereIs, type Keymap, type KeyBinding } from "./keymap";
import { formatKeySequence, type KeySequence } from "./keys";
import { BoundedKillRing } from "./kill-ring";
import { MinibufferSheet } from "./minibuffer.svelte";
import { ModeTable } from "./modes.svelte";
import { formQuestionOf, readOnTheSheet, type ReaderEditor } from "./parameter-readers";
import { RanLog, type CommandRun, type CommandStart } from "./ran-log";
import { nameOfSavedBuffer, restoredBuffers, sessionOf, type SavedBuffer } from "./session";
import { touchButtons, touchRowEntriesOf } from "./touch-row";

export class KernelEditor implements Editor, ReaderEditor {
  readonly lisp: Interpreter = createInterpreter();
  readonly ranLog = new RanLog();
  readonly echoArea = new EchoArea(this.ranLog);
  readonly minibuffer = new MinibufferSheet((text) => this.echoArea.say(text));
  readonly killRing: KillRing;
  readonly keys: KeyInput;
  private readonly globalBindings: Keymap;
  private readonly bufferList = new BufferList((error) => this.report(error));
  private readonly modes = new ModeTable(this.lisp);
  private readonly questions = new Map<ParameterKind, QuestionOfKind>();
  private runningCommands = $state(0);
  private runningLoads = $state(0);
  private definitionsVersion = $state(0);
  private touchRowValue = $state.raw<LispValue>(null);
  private restoring = false;
  private unrestoredBuffers: SavedBuffer[] = [];

  constructor(private readonly options: EditorOptions = {}) {
    this.killRing = new BoundedKillRing(options.writeClipboard);
    this.keys = new KeyInput({
      activeKeymaps: () => this.activeKeymaps(),
      runCommand: (name, keys) => this.runFromTheUser(name, keys),
      shownNameOfCommand: (name) => shownNameIn(this.lisp, name),
      labelOfPrefix: (binding) => this.labelOfPrefix(binding),
      clearEcho: () => this.clearEcho(),
      say: (text) => this.echoArea.say(text),
      giveToCurrentBuffer: (stroke) => {
        const buffer = this.current;
        if (buffer) this.bufferList.kinds.get(buffer.kind)?.receiveKey?.(buffer, stroke);
      },
    });
    this.globalBindings = this.modes.defineKeymap("global-map");
    this.globalBindings.bindKeymap("C-x", this.modes.defineKeymap("ctl-x-map"));
    this.globalBindings.bindKeymap("C-h", this.modes.defineKeymap("help-map"));
    this.modes.defineKeymap("minibuffer-map");
    this.lisp.onDefinitionsChanged(() => (this.definitionsVersion += 1));
    this.defineEditorVariables();
  }

  get buffers(): readonly Buffer[] {
    return this.bufferList.buffers;
  }

  get current(): Buffer | undefined {
    return this.bufferList.current;
  }

  get busy(): boolean {
    return this.runningCommands > 0;
  }

  get loading(): boolean {
    return this.runningLoads > 0;
  }

  get commandsRunning(): number {
    return this.runningCommands;
  }

  get echo(): string {
    return this.echoArea.text;
  }

  get messages(): readonly string[] {
    return this.echoArea.messages;
  }

  get globalMap(): Keymap {
    void this.modes.keymapVersion;
    return this.globalBindings;
  }

  get touchRow(): readonly TouchButton[] {
    void this.definitionsVersion;
    void this.modes.keymapVersion;
    const mode = this.current ? this.modeNamed(this.current.mode) : undefined;
    return touchButtons({
      modeEntries: mode?.touchRow ?? [],
      variableEntries: touchRowEntriesOf(this.touchRowValue),
      keymaps: this.activeKeymaps(),
      globalMap: this.globalMap,
      describe: (name) => this.lisp.describeFunction(name),
      currentName: (name) => currentNameOf(this.lisp, name),
    });
  }

  registerBufferKind(kind: BufferKind): void {
    this.bufferList.kinds.set(kind.kind, kind);
  }

  createBuffer(spec: BufferSpec): Buffer {
    const buffer = this.bufferList.create(spec);
    this.saveSession();
    return buffer;
  }

  show(buffer: Buffer): void {
    this.bufferList.show(buffer);
    this.saveSession();
  }

  stateOf(buffer: Buffer): string | undefined {
    const state = this.bufferList.kinds.get(buffer.kind)?.state?.(buffer);
    return state ?? (buffer.modified ? "not saved" : undefined);
  }

  doubtAboutKilling(buffer: Buffer): string | undefined {
    const doubt = this.bufferList.kinds.get(buffer.kind)?.doubtAboutKilling?.(buffer);
    if (doubt !== undefined || !buffer.modified) return doubt;
    return `Buffer ${buffer.name} modified; kill anyway? `;
  }

  kill(buffer: Buffer): void {
    this.bufferList.kill(buffer);
    this.saveSession();
  }

  showNextBuffer(): void {
    this.bufferList.showNext();
    this.saveSession();
  }

  showPreviousBuffer(): void {
    this.bufferList.showPrevious();
    this.saveSession();
  }

  bufferNamed(name: string): Buffer | undefined {
    return this.bufferList.named(name);
  }

  bufferVisiting(path: string): Buffer | undefined {
    return this.bufferList.visiting(path);
  }

  defineKeymap(name: string, parent?: string): Keymap {
    const parentMap = parent === undefined ? undefined : this.keymapNamed(parent);
    if (parent !== undefined && !parentMap) throw new Error(`Unknown keymap: ${parent}`);
    return this.modes.defineKeymap(name, parentMap);
  }

  defineKeymapWithParent(name: string, parent: Keymap | undefined): Keymap {
    return this.modes.defineKeymap(name, parent);
  }

  keymapNamed(name: string): Keymap | undefined {
    return this.modes.keymapNamed(name);
  }

  defineMode(spec: ModeSpec): Mode {
    return this.modes.defineMode(spec);
  }

  modeNamed(name: string): Mode | undefined {
    return this.modes.modeNamed(name);
  }

  activeKeymaps(): Keymap[] {
    if (this.minibuffer.active) return [this.keymapNamed("minibuffer-map")!];
    return this.keymapsOfCurrentBuffer();
  }

  keymapsOfCurrentBuffer(): Keymap[] {
    const mode = this.current ? this.modeNamed(this.current.mode) : undefined;
    if (!mode) return [this.globalMap];
    return mode.isolated ? [mode.keymap] : [mode.keymap, this.globalMap];
  }

  pressTouchButton(button: TouchButton): void {
    if ("command" in button.entry) this.runFromTheUser(button.entry.command, "button");
    else this.keys.pressFromButton(button.entry.key);
  }

  async runCommand(
    name: string,
    args?: readonly LispValue[],
    startedBy: CommandStart = "app",
  ): Promise<void> {
    const command = this.lisp.describeFunction(name);
    const run = command?.kind === "command" ? this.ranLog.started(command, startedBy) : undefined;
    const failure = await this.callCommand(name, args);
    if (!run) return;
    if (failure) this.ranLog.failed(run, failure);
    this.ranLog.ended(run);
  }

  async continueCommand(
    run: CommandRun | undefined,
    name: string,
    args?: readonly LispValue[],
  ): Promise<void> {
    const failure = await this.callCommand(name, args);
    if (run && failure) this.ranLog.failed(run, failure);
  }

  async callFunction(callee: LispValue, args: readonly LispValue[]): Promise<LispValue> {
    this.runningCommands += 1;
    try {
      return await this.lisp.call("funcall", [callee, ...args]);
    } finally {
      this.runningCommands -= 1;
    }
  }

  private runFromTheUser(name: string, startedBy: CommandStart): void {
    if (this.belongsToTheOpenPrompt(name)) void this.callCommand(name);
    else void this.runCommand(name, undefined, startedBy);
  }

  private belongsToTheOpenPrompt(name: string): boolean {
    return this.minibuffer.active !== undefined && whereIs(this.activeKeymaps(), name).length > 0;
  }

  private async callCommand(
    asked: string,
    args?: readonly LispValue[],
  ): Promise<Failure | undefined> {
    const name = currentNameOf(this.lisp, asked);
    if (!this.isCommand(name)) {
      this.echoArea.say(`${name} is not a command`);
      return undefined;
    }
    if (!this.busy) this.clearEcho();
    this.runningCommands += 1;
    try {
      this.lisp.setVariable("last-command", this.lisp.variable("this-command"));
      this.lisp.setVariable("this-command", intern(name));
      await this.lisp.call(name, args ?? (await this.readArguments(name)));
      return undefined;
    } catch (error) {
      this.report(error);
      return failureOf(error);
    } finally {
      this.runningCommands -= 1;
      this.saveSession();
    }
  }

  isCommand(name: string): boolean {
    return this.lisp.describeFunction(name)?.kind === "command";
  }

  async readArguments(name: string): Promise<LispValue[]> {
    const parameters = parametersBeforeTheRest(this.lisp.describeFunction(name)?.parameters ?? []);
    const asked = parameters.filter(isAsked);
    if (asked.length > 1 && asked.every(({ kind }) => kind !== "key")) {
      const answers = await this.readForm(shownNameIn(this.lisp, name), asked);
      return parameters.map((parameter) => (isAsked(parameter) ? answers.shift()! : null));
    }
    const values: LispValue[] = [];
    for (const parameter of parameters) values.push(await this.readArgument(parameter));
    return values;
  }

  registerQuestion(kind: ParameterKind, question: QuestionOfKind): void {
    this.questions.set(kind, question);
  }

  registeredQuestion(kind: ParameterKind): QuestionOfKind | undefined {
    return this.questions.get(kind);
  }

  readParameter(parameter: Parameter): Promise<LispValue> {
    return readOnTheSheet(parameter, this);
  }

  async readForm(title: string, parameters: readonly Parameter[]): Promise<LispValue[]> {
    for (const { name, kind, rest } of parameters) {
      if (kind === "key") throw new LispError("error", `A form cannot ask for a key: ${name}`);
      if (rest) throw new LispError("error", `A form cannot ask for the rest: ${name}`);
    }
    const questions = parameters.map((parameter) => formQuestionOf(parameter, this));
    return this.minibuffer.readForm(title, questions);
  }

  message(text: string): void {
    this.echoArea.message(text);
  }

  clearEcho(): void {
    this.echoArea.clear();
  }

  readKeySequence(prompt: string): Promise<KeySequence> {
    return this.keys.readKeySequence(
      (keys) => lookupKey(this.activeKeymaps(), keys).kind !== "prefix",
      (keys) => this.echoArea.say(`${prompt}${formatKeySequence(keys)}`),
    );
  }

  sayPrompt(text: string): void {
    this.echoArea.say(text);
  }

  report(error: unknown): void {
    const failure = failureOf(error);
    if (failure.kind === "quit") this.echoArea.say("Quit");
    else if (failure.kind === "user-error") this.echoArea.say(failure.text);
    else this.echoArea.message(failure.text);
  }

  async runHook(name: string, ...args: LispValue[]): Promise<void> {
    if (!this.lisp.isBound(name)) return;
    for (const hookFunction of listToArray(this.lisp.variable(name))) {
      try {
        await this.lisp.call(callableOf(hookFunction), args);
      } catch (error) {
        this.report(error);
      }
    }
  }

  async load(source: string, origin: string): Promise<LoadFailure | undefined> {
    this.runningLoads += 1;
    this.runningCommands += 1;
    try {
      await this.lisp.evaluateSource(source, origin);
      return undefined;
    } catch (error) {
      const failure = loadFailureOf(error, source, origin);
      this.echoArea.message(failure.text);
      return failure;
    } finally {
      this.runningCommands -= 1;
      this.runningLoads -= 1;
    }
  }

  async restoreSession(): Promise<void> {
    const session = this.options.session?.load();
    if (!session) return;
    this.restoring = true;
    this.unrestoredBuffers = [];
    try {
      const restored = await restoredBuffers(session, this.bufferList.kinds, (entry, error) =>
        this.keepUnrestored(entry, error),
      );
      const current = restored[session.current];
      if (current && this.buffers.includes(current)) this.bufferList.show(current);
    } finally {
      this.restoring = false;
      this.saveSession();
    }
  }

  keepSession(): void {
    this.saveSession();
  }

  private keepUnrestored(entry: SavedBuffer, error: unknown): void {
    this.unrestoredBuffers.push(entry);
    const failure = failureOf(error);
    const reason = failure.kind === "quit" ? "Quit" : failure.text;
    this.echoArea.message(`${nameOfSavedBuffer(entry)} did not come back: ${reason}`);
  }

  private async readArgument(parameter: Parameter): Promise<LispValue> {
    if (!isAsked(parameter)) return null;
    const value = await this.readParameter(parameter);
    return parameter.optional && value === "" ? null : value;
  }

  private saveSession(): void {
    const store = this.options.session;
    if (!store || this.restoring) return;
    try {
      const session = sessionOf(this.buffers, this.current, this.bufferList.kinds);
      session.buffers.push(...this.unrestoredBuffers);
      store.save(session);
    } catch (error) {
      this.report(error);
    }
  }

  private labelOfPrefix(binding: KeyBinding): string {
    if (binding.target.kind === "prefix" && this.modes.isNamedKeymap(binding.target.keymap)) {
      return binding.target.keymap.name;
    }
    return formatKeySequence(binding.keys);
  }

  private defineEditorVariables(): void {
    this.lisp.defineVariable({
      name: "touch-row",
      doc: "The commands (symbols) and keys (strings) every mode shows as buttons after its own.",
      get: () => this.touchRowValue,
      set: (value) => (this.touchRowValue = value),
    });
    this.lisp.defineVariable({ name: "this-command", doc: "The command running now." });
    this.lisp.defineVariable({ name: "last-command", doc: "The command that ran before." });
    this.lisp.defineVariable({
      name: "default-directory",
      doc: "The folder of the current buffer.",
      kind: "directory",
      get: () => this.current?.directory ?? "~",
      set: (value) => {
        if (this.current && typeof value === "string") this.current.directory = value;
      },
    });
  }
}

function parametersBeforeTheRest(parameters: readonly Parameter[]): readonly Parameter[] {
  const rest = parameters.findIndex((parameter) => parameter.rest);
  return rest === -1 ? parameters : parameters.slice(0, rest);
}

function isAsked({ optional, prompt }: Parameter): boolean {
  return !optional || prompt !== undefined;
}

export function callableOf(value: LispValue): LispFunction | string {
  if (value instanceof LispSymbol) return value.name;
  if (isLispFunction(value)) return value;
  throw new LispError("invalid-function", `Invalid function: ${printValue(value)}`);
}

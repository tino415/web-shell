import type {
  FunctionDescription,
  Interpreter,
  NativeFunction,
  NativeVariable,
  Parameter,
  ParameterKind,
} from "../lisp/contract";
import type { LispFunction, LispValue } from "../lisp/values";
import type {
  ActiveForm,
  ActiveMinibuffer,
  Buffer,
  BufferKind,
  BufferSpec,
  Candidate,
  Editor,
  FormField,
  FormQuestion,
  KeyOutcome,
  KeyReader,
  KillRing,
  LoadFailure,
  Minibuffer,
  MinibufferRequest,
  Mode,
  ModeSpec,
  PrefixChoice,
  QuestionOfKind,
  TouchButton,
  TouchRowEntry,
} from "../kernel/contract";
import { Keymap } from "../kernel/keymap";
import type { KeySequence, KeyStroke, StickyModifiers } from "../kernel/keys";
import { RanLog, type CommandRun, type CommandStart } from "../kernel/ran-log";

export class FakeEditor implements Editor {
  readonly lisp = new FakeInterpreter();
  readonly keys = new FakeKeyReader();
  readonly minibuffer = new FakeMinibuffer();
  readonly killRing = new FakeKillRing();
  readonly globalMap = new Keymap("global-map");
  readonly ranLog = new RanLog();

  buffers = $state<Buffer[]>([]);
  current = $state<Buffer | undefined>(undefined);
  touchRow = $state<TouchButton[]>([]);
  busy = $state(false);
  loading = $state(false);
  echo = $state("");
  messages = $state<string[]>([]);

  readonly commandsRun: {
    name: string;
    args: readonly LispValue[];
    startedBy: CommandStart;
  }[] = [];
  readonly touchButtonsPressed: TouchButton[] = [];
  readonly bufferKinds = new Map<string, BufferKind>();
  readonly loaded: { source: string; origin: string }[] = [];
  readonly reported: unknown[] = [];

  private readonly keymaps = new Map<string, Keymap>([["global-map", this.globalMap]]);
  private readonly modes = new Map<string, Mode>();
  private nextBufferId = 1;

  registerBufferKind(kind: BufferKind): void {
    this.bufferKinds.set(kind.kind, kind);
  }

  createBuffer(spec: BufferSpec): Buffer {
    const buffer = new FakeBuffer(this.nextBufferId++, spec, this.uniqueName(spec.name));
    this.buffers = [...this.buffers, buffer];
    return buffer;
  }

  show(buffer: Buffer): void {
    this.buffers = [buffer, ...this.buffers.filter((other) => other !== buffer)];
    this.current = buffer;
  }

  kill(buffer: Buffer): void {
    this.buffers = this.buffers.filter((other) => other !== buffer);
    if (this.current === buffer) this.current = this.buffers[0];
  }

  bufferNamed(name: string): Buffer | undefined {
    return this.buffers.find((buffer) => buffer.name === name);
  }

  bufferVisiting(path: string): Buffer | undefined {
    return this.buffers.find((buffer) => buffer.path === path);
  }

  stateOf(buffer: Buffer): string | undefined {
    const state = this.bufferKinds.get(buffer.kind)?.state?.(buffer);
    return state ?? (buffer.modified ? "not saved" : undefined);
  }

  defineKeymap(name: string, parent?: string): Keymap {
    const keymap = new Keymap(name, parent === undefined ? undefined : this.keymaps.get(parent));
    this.keymaps.set(name, keymap);
    return keymap;
  }

  keymapNamed(name: string): Keymap | undefined {
    return this.keymaps.get(name);
  }

  defineMode(spec: ModeSpec): Mode {
    const parentMap = spec.parent === undefined ? undefined : `${spec.parent}-map`;
    const mode: Mode = {
      name: spec.name,
      label: spec.label ?? spec.name,
      parent: spec.parent,
      keymap: this.defineKeymap(`${spec.name}-map`, parentMap),
      isolated: spec.isolated ?? false,
      touchRow: spec.touchRow ?? [],
    };
    this.modes.set(spec.name, mode);
    return mode;
  }

  modeNamed(name: string): Mode | undefined {
    return this.modes.get(name);
  }

  activeKeymaps(): Keymap[] {
    const mode = this.current === undefined ? undefined : this.modes.get(this.current.mode);
    if (mode === undefined) return [this.globalMap];
    return mode.isolated ? [mode.keymap] : [mode.keymap, this.globalMap];
  }

  pressTouchButton(button: TouchButton): void {
    this.touchButtonsPressed.push(button);
  }

  async runCommand(
    name: string,
    args: readonly LispValue[] = [],
    startedBy: CommandStart = "app",
  ): Promise<void> {
    this.commandsRun.push({ name, args, startedBy });
  }

  async continueCommand(
    _run: CommandRun | undefined,
    name: string,
    args?: readonly LispValue[],
  ): Promise<void> {
    await this.runCommand(name, args);
  }

  callFunction(callee: LispValue, args: readonly LispValue[]): Promise<LispValue> {
    return this.lisp.call(callee as LispFunction, args);
  }

  registerQuestion(_kind: ParameterKind, _question: QuestionOfKind): void {}

  async readParameter(parameter: Parameter): Promise<LispValue> {
    throw new Error(`The fake reads no ${parameter.kind}`);
  }

  async readForm(title: string): Promise<LispValue[]> {
    throw new Error(`The fake reads no form: ${title}`);
  }

  message(text: string): void {
    this.echo = text;
    this.messages = [...this.messages, text];
    this.ranLog.said(text);
  }

  clearEcho(): void {
    this.echo = "";
  }

  report(error: unknown): void {
    this.reported.push(error);
    this.message(error instanceof Error ? error.message : String(error));
  }

  async runHook(): Promise<void> {}

  async load(source: string, origin: string): Promise<LoadFailure | undefined> {
    this.loaded.push({ source, origin });
    return undefined;
  }

  async restoreSession(): Promise<void> {}

  keepSession(): void {}

  get commandNames(): string[] {
    return this.commandsRun.map((command) => command.name);
  }

  private uniqueName(name: string): string {
    if (this.bufferNamed(name) === undefined) return name;
    let index = 2;
    while (this.bufferNamed(`${name}<${index}>`) !== undefined) index++;
    return `${name}<${index}>`;
  }
}

export class FakeBuffer implements Buffer {
  readonly kind: string;
  readonly content: unknown;
  readonly locals = new Map<string, LispValue>();
  name = $state("");
  view = $state("");
  mode = $state("");
  path = $state<string | undefined>(undefined);
  directory = $state("/");
  modified = $state(false);
  readOnly = $state(false);

  constructor(
    readonly id: number,
    spec: BufferSpec,
    name: string,
  ) {
    this.kind = spec.kind;
    this.content = spec.content;
    this.name = name;
    this.view = spec.view ?? spec.kind;
    this.mode = spec.mode;
    this.path = spec.path;
    this.directory = spec.directory ?? "/";
    this.readOnly = spec.readOnly ?? false;
  }
}

export class FakeKeyReader implements KeyReader {
  pending = $state<KeySequence>([]);
  continuations = $state<PrefixChoice[]>([]);
  sticky = $state<StickyModifiers>({ control: false, meta: false });

  keyboardOutcome: KeyOutcome = "unhandled";
  readonly keyboardPresses: KeyStroke[] = [];
  readonly buttonPresses: KeyStroke[] = [];
  cancels = 0;

  toggleSticky(modifier: keyof StickyModifiers): void {
    this.sticky = { ...this.sticky, [modifier]: !this.sticky[modifier] };
  }

  pressFromKeyboard(stroke: KeyStroke): KeyOutcome {
    this.keyboardPresses.push(stroke);
    return this.keyboardOutcome;
  }

  pressFromButton(stroke: KeyStroke): void {
    this.buttonPresses.push(stroke);
  }

  offerTypedText(): boolean {
    return false;
  }

  readKey(): Promise<KeyStroke> {
    return new Promise(() => undefined);
  }

  cancel(): void {
    this.cancels++;
    this.pending = [];
    this.continuations = [];
  }

  openPrefix(pending: KeySequence, continuations: PrefixChoice[]): void {
    this.pending = pending;
    this.continuations = continuations;
  }
}

export class FakeMinibuffer implements Minibuffer {
  active = $state<ActiveMinibuffer | undefined>(undefined);
  form = $state<ActiveForm | undefined>(undefined);

  readonly inputs: string[] = [];
  readonly picked: Candidate[] = [];
  readonly selectionMoves: number[] = [];
  accepted = 0;
  quitted = 0;
  completed = 0;
  readonly fieldsUsed: number[] = [];
  readonly buttonsPressed: { index: number; value: string }[] = [];
  unfolded = 0;
  ran = 0;

  open(
    prompt: string,
    candidates: Candidate[] = [],
    selected = 0,
    input = "",
    takesOnlyAListedName = false,
  ): void {
    this.active = { prompt, input, candidates, selected, takesOnlyAListedName };
  }

  openForm(
    fields: FormField[],
    { folded = false, canRun = true, candidates = [] as Candidate[] } = {},
  ): void {
    this.form = { title: "Find text", fields, inUse: 0, folded, canRun };
    this.open(fields[0]!.label, candidates, -1, fields[0]!.input);
  }

  close(): void {
    this.active = undefined;
    this.form = undefined;
  }

  read(request: MinibufferRequest): Promise<string> {
    const takesOnlyAListedName = request.requireMatch === true && request.completion !== undefined;
    this.open(request.prompt, [], 0, request.initial ?? "", takesOnlyAListedName);
    return new Promise(() => undefined);
  }

  setInput(text: string): void {
    this.inputs.push(text);
    if (this.active) this.active = { ...this.active, input: text };
  }

  moveSelection(delta: number): void {
    this.selectionMoves.push(delta);
  }

  complete(): void {
    this.completed++;
  }

  accept(): void {
    this.accepted++;
    this.close();
  }

  pick(candidate: Candidate): void {
    this.picked.push(candidate);
    this.close();
  }

  quit(): void {
    this.quitted++;
    this.close();
  }

  readForm(title: string, _questions: readonly FormQuestion[]): Promise<LispValue[]> {
    throw new Error(`The fake reads no form: ${title}`);
  }

  useField(index: number): void {
    this.fieldsUsed.push(index);
    if (this.form) this.form = { ...this.form, inUse: index };
  }

  useTheFieldBefore(): void {}

  pressButton(index: number, value: string): void {
    this.buttonsPressed.push({ index, value });
  }

  unfold(): void {
    this.unfolded++;
  }

  run(): void {
    this.ran++;
  }
}

export class FakeInterpreter implements Interpreter {
  readonly natives = new Map<string, NativeFunction>();
  readonly descriptions: FunctionDescription[] = [];
  readonly calls: { callee: LispFunction | string; args: readonly LispValue[] }[] = [];

  defineFunction(native: NativeFunction): void {
    this.natives.set(native.name, native);
  }

  defineVariable(_variable: NativeVariable): void {}

  acceptFormerName(): void {}

  isBound(): boolean {
    return false;
  }

  variable(name: string): LispValue {
    throw new Error(`The fake has no variable ${name}`);
  }

  setVariable(): void {}

  functionNamed(): LispFunction | undefined {
    return undefined;
  }

  describeFunction(name: string): FunctionDescription | undefined {
    return this.describeFunctions().find((description) => description.name === name);
  }

  describeFunctions(): FunctionDescription[] {
    const ofNatives = [...this.natives.values()].map(describeNative);
    return [...this.descriptions, ...ofNatives];
  }

  describeVariables(): [] {
    return [];
  }

  evaluateSource(): Promise<LispValue> {
    throw new Error("The fake does not evaluate Lisp");
  }

  async call(callee: LispFunction | string, args: readonly LispValue[]): Promise<LispValue> {
    this.calls.push({ callee, args });
    const native = typeof callee === "string" ? this.natives.get(callee) : undefined;
    return native === undefined ? null : ((await native.run(...args)) as LispValue);
  }

  requestQuit(): void {}

  waitOrQuit<T>(wait: Promise<T>): Promise<T> {
    return wait;
  }

  onTrace(): () => void {
    return () => undefined;
  }

  onDefinitionsChanged(): () => void {
    return () => undefined;
  }

  async run(name: string, ...args: LispValue[]): Promise<unknown> {
    const native = this.natives.get(name);
    if (native === undefined) throw new Error(`No native ${name}`);
    return native.run(...args);
  }
}

class FakeKillRing implements KillRing {
  private readonly entries: string[] = [];

  push(text: string): void {
    this.entries.unshift(text);
  }

  replaceHead(text: string): void {
    this.entries[0] = text;
  }

  current(): string | undefined {
    return this.entries[0];
  }

  rotate(): string | undefined {
    const first = this.entries.shift();
    if (first !== undefined) this.entries.push(first);
    return this.entries[0];
  }
}

function describeNative(native: NativeFunction): FunctionDescription {
  return {
    name: native.name,
    kind: native.interactive ? "command" : "function",
    doc: native.doc,
    parameters: native.parameters,
    button: native.button,
    category: native.category,
    native: true,
  };
}

export function touchButton(label: string, keys: string, entry: TouchRowEntry): TouchButton {
  return { label, keys, entry };
}

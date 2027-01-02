import type { Component } from "svelte";
import type { Interpreter, Parameter, ParameterKind } from "../lisp/contract";
import type { LispValue } from "../lisp/values";
import type { Keymap } from "./keymap";
import type { KeySequence, KeyStroke, StickyModifiers } from "./keys";
import type { CommandRun, CommandStart, RanLog } from "./ran-log";

export interface Editor {
  readonly lisp: Interpreter;

  readonly buffers: readonly Buffer[];
  readonly current: Buffer | undefined;
  registerBufferKind(kind: BufferKind): void;
  createBuffer(spec: BufferSpec): Buffer;
  show(buffer: Buffer): void;
  kill(buffer: Buffer): void;
  bufferNamed(name: string): Buffer | undefined;
  bufferVisiting(path: string): Buffer | undefined;
  stateOf(buffer: Buffer): string | undefined;

  readonly globalMap: Keymap;
  defineKeymap(name: string, parent?: string): Keymap;
  keymapNamed(name: string): Keymap | undefined;
  defineMode(spec: ModeSpec): Mode;
  modeNamed(name: string): Mode | undefined;
  activeKeymaps(): Keymap[];

  readonly keys: KeyReader;
  readonly touchRow: readonly TouchButton[];
  pressTouchButton(button: TouchButton): void;

  readonly busy: boolean;
  readonly loading: boolean;
  readonly ranLog: RanLog;
  runCommand(name: string, args?: readonly LispValue[], startedBy?: CommandStart): Promise<void>;
  continueCommand(
    run: CommandRun | undefined,
    name: string,
    args?: readonly LispValue[],
  ): Promise<void>;
  callFunction(callee: LispValue, args: readonly LispValue[]): Promise<LispValue>;
  registerQuestion(kind: ParameterKind, question: QuestionOfKind): void;
  readParameter(parameter: Parameter): Promise<LispValue>;
  readForm(title: string, parameters: readonly Parameter[]): Promise<LispValue[]>;

  readonly minibuffer: Minibuffer;

  readonly echo: string;
  readonly messages: readonly string[];
  message(text: string): void;
  clearEcho(): void;
  report(error: unknown): void;

  readonly killRing: KillRing;
  runHook(name: string, ...args: LispValue[]): Promise<void>;

  load(source: string, origin: string): Promise<LoadFailure | undefined>;
  restoreSession(): Promise<void>;
  keepSession(): void;
}

export interface LoadFailure {
  text: string;
  line?: number;
  wasQuit?: boolean;
}

export interface Buffer {
  readonly id: number;
  readonly kind: string;
  readonly content: unknown;
  readonly locals: Map<string, LispValue>;
  name: string;
  view: string;
  mode: string;
  path: string | undefined;
  directory: string;
  modified: boolean;
  readOnly: boolean;
}

export interface BufferSpec {
  kind: string;
  name: string;
  mode: string;
  content: unknown;
  view?: string;
  path?: string;
  directory?: string;
  readOnly?: boolean;
}

export interface BufferKind {
  kind: string;
  receiveKey?(buffer: Buffer, stroke: KeyStroke): boolean;
  state?(buffer: Buffer): string | undefined;
  doubtAboutKilling?(buffer: Buffer): string | undefined;
  killed?(buffer: Buffer): void;
  saved?(buffer: Buffer): unknown;
  restore?(saved: unknown): Promise<Buffer | undefined>;
}

export interface ModeSpec {
  name: string;
  label?: string;
  parent?: string;
  isolated?: boolean;
  touchRow?: readonly TouchRowEntry[];
}

export interface Mode {
  readonly name: string;
  readonly label: string;
  readonly parent: string | undefined;
  readonly keymap: Keymap;
  readonly isolated: boolean;
  touchRow: readonly TouchRowEntry[];
}

export type TouchRowEntry = { command: string } | { key: KeyStroke };

export interface TouchButton {
  label: string;
  keys: string;
  entry: TouchRowEntry;
}

export type KeyOutcome = "handled" | "unhandled";

export interface KeyReader {
  readonly pending: KeySequence;
  readonly continuations: readonly PrefixChoice[];
  readonly sticky: StickyModifiers;
  toggleSticky(modifier: keyof StickyModifiers): void;
  pressFromKeyboard(stroke: KeyStroke): KeyOutcome;
  pressFromButton(stroke: KeyStroke): void;
  offerTypedText(text: string): boolean;
  readKey(): Promise<KeyStroke>;
  cancel(): void;
}

export interface PrefixChoice {
  key: KeyStroke;
  label: string;
  isPrefix: boolean;
}

export type QuestionOfKind = (parameter: Parameter, editor: Editor) => TextQuestion;

export interface TextQuestion {
  readonly request: MinibufferRequest;
  valueOf(text: string): LispValue;
}

export interface Minibuffer {
  readonly active: ActiveMinibuffer | undefined;
  readonly form: ActiveForm | undefined;
  read(request: MinibufferRequest): Promise<string>;
  readForm(title: string, questions: readonly FormQuestion[]): Promise<LispValue[]>;
  setInput(text: string): void;
  moveSelection(delta: number): void;
  complete(): void;
  accept(): void;
  pick(candidate: Candidate): void;
  quit(): void;
  useField(index: number): void;
  useTheFieldBefore(): void;
  pressButton(index: number, value: string): void;
  unfold(): void;
  run(): void;
}

export interface FormQuestion extends TextQuestion {
  readonly label: string;
  readonly optional: boolean;
  readonly buttons?: readonly Candidate[];
}

export interface ActiveForm {
  readonly title: string;
  readonly fields: readonly FormField[];
  readonly inUse: number;
  readonly folded: boolean;
  readonly canRun: boolean;
}

export interface FormField {
  readonly label: string;
  readonly optional: boolean;
  readonly input: string;
  readonly buttons?: readonly Candidate[];
  readonly wrong?: string;
}

export interface MinibufferRequest {
  prompt: string;
  initial?: string;
  completion?: CompletionSource;
  requireMatch?: boolean;
}

export interface ActiveMinibuffer {
  readonly prompt: string;
  readonly input: string;
  readonly candidates: readonly Candidate[];
  readonly selected: number;
  readonly takesOnlyAListedName: boolean;
}

export interface Candidate {
  value: string;
  label?: string;
  detail?: string;
  continues?: boolean;
}

export type CompletionSource = (
  input: string,
) => readonly Candidate[] | Promise<readonly Candidate[]>;

export interface KillRing {
  push(text: string): void;
  replaceHead(text: string): void;
  current(): string | undefined;
  rotate(): string | undefined;
}

export interface SessionStore {
  load(): SavedSession | undefined;
  save(session: SavedSession): void;
}

export interface SavedSession {
  buffers: { kind: string; saved: unknown }[];
  current: number;
}

export interface EditorOptions {
  session?: SessionStore;
  writeClipboard?: (text: string) => void;
}

export type BufferView = Component<{ editor: Editor; buffer: Buffer }>;

export interface Feature {
  name: string;
  views?: Record<string, BufferView>;
  install(editor: Editor): void | Promise<void>;
}

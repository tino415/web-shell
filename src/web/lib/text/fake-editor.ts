import type {
  Buffer,
  BufferKind,
  BufferSpec,
  Editor,
  KillRing,
  MinibufferRequest,
  ModeSpec,
} from "../kernel/contract";
import { LispError, type NativeFunction, type Parameter } from "../lisp/contract";
import type { LispFunction, LispValue } from "../lisp/values";

export class FakeKillRing implements KillRing {
  entries: string[] = [];
  private index = 0;

  push(text: string): void {
    this.entries.unshift(text);
    this.index = 0;
  }

  replaceHead(text: string): void {
    this.entries[0] = text;
    this.index = 0;
  }

  current(): string | undefined {
    return this.entries[this.index];
  }

  rotate(): string | undefined {
    if (this.entries.length === 0) return undefined;
    this.index = (this.index + 1) % this.entries.length;
    return this.current();
  }
}

export interface FakeEditor {
  editor: Editor;
  buffers: Buffer[];
  natives: Map<string, NativeFunction>;
  lispFunctions: Map<string, (...args: LispValue[]) => LispValue | Promise<LispValue>>;
  kinds: BufferKind[];
  modes: ModeSpec[];
  messages: string[];
  reports: unknown[];
  hooks: string[];
  echoClears: number;
  prompts: string[];
  loaded: string[];
  answers: string[];
  parameterAnswers: LispValue[];
  killRing: FakeKillRing;
  run(name: string, ...args: LispValue[]): Promise<unknown>;
}

export function createFakeEditor(): FakeEditor {
  const fake: FakeEditor = {
    editor: undefined as unknown as Editor,
    buffers: [],
    natives: new Map(),
    lispFunctions: new Map(),
    kinds: [],
    modes: [],
    messages: [],
    reports: [],
    hooks: [],
    echoClears: 0,
    prompts: [],
    loaded: [],
    answers: [],
    parameterAnswers: [],
    killRing: new FakeKillRing(),
    async run(name, ...args) {
      const native = fake.natives.get(name);
      if (!native) throw new Error(`No native ${name}`);
      return native.run(...args);
    },
  };
  let nextId = 1;
  const editor = {
    lisp: {
      defineFunction: (native: NativeFunction) => fake.natives.set(native.name, native),
      functionNamed: (name: string) =>
        fake.natives.has(name) || fake.lispFunctions.has(name)
          ? ({ lispFunction: true, name } as LispFunction)
          : undefined,
      call: async (callee: LispFunction | string, args: readonly LispValue[]) => {
        const name = typeof callee === "string" ? callee : callee.name;
        const defined = fake.lispFunctions.get(name);
        if (defined) return defined(...args);
        const native = fake.natives.get(name);
        if (native) return (await native.run(...args)) as LispValue;
        throw new LispError("void-function", name);
      },
    },
    get buffers() {
      return fake.buffers;
    },
    get current() {
      return fake.buffers[0];
    },
    registerBufferKind: (kind: BufferKind) => fake.kinds.push(kind),
    createBuffer(spec: BufferSpec): Buffer {
      const buffer: Buffer = {
        id: nextId++,
        kind: spec.kind,
        content: spec.content,
        locals: new Map(),
        name: uniqueName(fake.buffers, spec.name),
        view: spec.view ?? spec.kind,
        mode: spec.mode,
        path: spec.path,
        directory: spec.directory ?? "/",
        modified: false,
        readOnly: spec.readOnly ?? false,
      };
      fake.buffers.push(buffer);
      return buffer;
    },
    show(buffer: Buffer) {
      fake.buffers = [buffer, ...fake.buffers.filter((other) => other !== buffer)];
    },
    kill(buffer: Buffer) {
      fake.buffers = fake.buffers.filter((other) => other !== buffer);
    },
    bufferNamed: (name: string) => fake.buffers.find((buffer) => buffer.name === name),
    bufferVisiting: (path: string) => fake.buffers.find((buffer) => buffer.path === path),
    modeNamed: (name: string) => fake.modes.find((mode) => mode.name === name),
    defineMode: (spec: ModeSpec) => fake.modes.push(spec),
    keys: { offerTypedText: () => false },
    minibuffer: {
      read: async (request: MinibufferRequest) => {
        fake.prompts.push(request.prompt);
        const answer = fake.answers.shift();
        if (answer === undefined) throw new LispError("quit", "Quit");
        return answer;
      },
    },
    readParameter: async (parameter: Parameter) => {
      fake.prompts.push(parameter.prompt ?? parameter.name);
      const answer = fake.parameterAnswers.shift();
      if (answer === undefined) throw new LispError("quit", "Quit");
      return answer;
    },
    readForm: async (_title: string, parameters: readonly Parameter[]) => {
      fake.prompts.push(...parameters.map(({ prompt, name }) => prompt ?? name));
      if (fake.parameterAnswers.length === 0) throw new LispError("quit", "Quit");
      return fake.parameterAnswers.splice(0, parameters.length);
    },
    message: (text: string) => fake.messages.push(text),
    report: (error: unknown) => fake.reports.push(error),
    clearEcho: () => (fake.echoClears += 1),
    killRing: fake.killRing,
    runHook: async (name: string) => {
      fake.hooks.push(name);
    },
    loading: false,
    load: async (_source: string, origin: string) => {
      fake.loaded.push(origin);
      return undefined;
    },
  };
  fake.editor = editor as unknown as Editor;
  return fake;
}

function uniqueName(buffers: readonly Buffer[], name: string): string {
  let candidate = name;
  for (let index = 2; buffers.some((buffer) => buffer.name === candidate); index++) {
    candidate = `${name}<${index}>`;
  }
  return candidate;
}

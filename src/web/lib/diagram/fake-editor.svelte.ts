import { vi } from "vitest";
import type { Buffer, Editor } from "../kernel/contract";
import { Keymap } from "../kernel/keymap";
import { createInterpreter, type LispValue, type Parameter } from "../lisp";
import { TextBuffer } from "../text/text-buffer.svelte";
import type { DiagramStyle } from "./style";
import type { StyleStore } from "./style-store";

export class MemoryStyleStore implements StyleStore {
  saved: DiagramStyle | undefined = undefined;

  load(): DiagramStyle {
    return this.saved ?? "flow";
  }

  save(style: DiagramStyle): void {
    this.saved = style;
  }
}

export interface FakeEditor {
  editor: Editor;
  buffer: Buffer;
  text: TextBuffer;
  answers: string[];
  values: LispValue[];
  reported: unknown[];
  messages: string[];
  readonly echoClears: number;
  styles: MemoryStyleStore;
  whileAsking: () => void;
}

export function fakeEditor(source: string, view = "diagram"): FakeEditor {
  const text = new TextBuffer({ text: source });
  const answers: string[] = [];
  const values: LispValue[] = [];
  const reported: unknown[] = [];
  const messages: string[] = [];
  let echoClears = 0;
  const asking = { whileAsking: () => {} };
  const lisp = createInterpreter();
  const buffer = {
    id: 1,
    kind: "text",
    content: text,
    locals: new Map(),
    name: "notes.lisp",
    view,
    mode: view === "diagram" ? "diagram-mode" : "lisp-mode",
    path: undefined,
    directory: "/",
    modified: false,
    readOnly: false,
  } satisfies Buffer;
  const editor = {
    lisp,
    globalMap: new Keymap("global-map"),
    current: buffer,
    minibuffer: {
      read: vi.fn(async () => {
        asking.whileAsking();
        const answer = answers.shift();
        if (answer === undefined) throw new Error("no answer left");
        return answer;
      }),
    },
    readParameter: vi.fn(async (_parameter: Parameter) => {
      asking.whileAsking();
      return values.shift() ?? null;
    }),
    message: (line: string) => messages.push(line),
    report: (error: unknown) => reported.push(error),
    clearEcho: () => {
      echoClears += 1;
    },
  } as unknown as Editor;
  return {
    editor,
    buffer,
    text,
    answers,
    values,
    reported,
    messages,
    get echoClears() {
      return echoClears;
    },
    styles: new MemoryStyleStore(),
    set whileAsking(action: () => void) {
      asking.whileAsking = action;
    },
    get whileAsking() {
      return asking.whileAsking;
    },
  };
}

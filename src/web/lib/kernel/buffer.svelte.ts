import type { LispValue } from "../lisp/values";
import type { Buffer, BufferSpec } from "./contract";

export class EditorBuffer implements Buffer {
  readonly locals = new Map<string, LispValue>();
  name = $state("");
  view = $state("");
  mode = $state("");
  path = $state<string | undefined>(undefined);
  directory = $state("");
  modified = $state(false);
  readOnly = $state(false);

  constructor(
    readonly id: number,
    readonly kind: string,
    readonly content: unknown,
    fields: { name: string; view: string; mode: string; directory: string } & Pick<
      BufferSpec,
      "path" | "readOnly"
    >,
  ) {
    this.name = fields.name;
    this.view = fields.view;
    this.mode = fields.mode;
    this.path = fields.path;
    this.directory = fields.directory;
    this.readOnly = fields.readOnly ?? false;
  }
}

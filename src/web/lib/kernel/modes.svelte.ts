import type { Interpreter } from "../lisp/contract";
import type { Mode, ModeSpec, TouchRowEntry } from "./contract";
import type { Keymap } from "./keymap";
import { WatchedKeymap } from "./watched-keymap";

export class ModeTable {
  keymapVersion = $state(0);
  private readonly keymaps = new Map<string, Keymap>();
  private readonly modes = new Map<string, EditorMode>();

  constructor(private readonly lisp: Interpreter) {}

  defineKeymap(name: string, parent?: Keymap): Keymap {
    const existing = this.keymaps.get(name);
    if (existing) return existing;
    const keymap = new WatchedKeymap(name, parent, () => (this.keymapVersion += 1));
    this.keymaps.set(name, keymap);
    this.lisp.defineVariable({ name, doc: `The keymap ${name}.`, value: keymap });
    return keymap;
  }

  keymapNamed(name: string): Keymap | undefined {
    return this.keymaps.get(name);
  }

  isNamedKeymap(keymap: Keymap): boolean {
    return this.keymaps.get(keymap.name) === keymap;
  }

  defineMode(spec: ModeSpec): Mode {
    const existing = this.modes.get(spec.name);
    if (existing) {
      existing.update(spec);
      return existing;
    }
    const parent = spec.parent === undefined ? undefined : this.modes.get(spec.parent);
    if (spec.parent !== undefined && !parent) throw new Error(`Unknown mode: ${spec.parent}`);
    const keymap = this.defineKeymap(`${spec.name}-map`, parent?.keymap);
    const mode = new EditorMode(spec.name, keymap, (name) => this.modes.get(name));
    mode.update(spec);
    this.modes.set(spec.name, mode);
    return mode;
  }

  modeNamed(name: string): Mode | undefined {
    return this.modes.get(name);
  }
}

class EditorMode implements Mode {
  private ownLabel = $state<string | undefined>(undefined);
  private ownParent = $state<string | undefined>(undefined);
  private ownIsolated = $state<boolean | undefined>(undefined);
  private ownTouchRow = $state.raw<readonly TouchRowEntry[] | undefined>(undefined);

  constructor(
    readonly name: string,
    readonly keymap: Keymap,
    private readonly modeNamed: (name: string) => Mode | undefined,
  ) {}

  update(spec: ModeSpec): void {
    if (spec.label !== undefined) this.ownLabel = spec.label;
    if (spec.parent !== undefined) this.ownParent = spec.parent;
    if (spec.isolated !== undefined) this.ownIsolated = spec.isolated;
    if (spec.touchRow !== undefined) this.ownTouchRow = spec.touchRow;
  }

  get label(): string {
    return this.ownLabel ?? labelOfModeName(this.name);
  }

  get parent(): string | undefined {
    return this.ownParent;
  }

  get isolated(): boolean {
    return this.ownIsolated ?? this.parentMode()?.isolated ?? false;
  }

  get touchRow(): readonly TouchRowEntry[] {
    return this.ownTouchRow ?? this.parentMode()?.touchRow ?? [];
  }

  set touchRow(entries: readonly TouchRowEntry[]) {
    this.ownTouchRow = entries;
  }

  private parentMode(): Mode | undefined {
    return this.ownParent === undefined ? undefined : this.modeNamed(this.ownParent);
  }
}

function labelOfModeName(name: string): string {
  const base = name.replace(/-mode$/, "");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

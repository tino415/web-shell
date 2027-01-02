import {
  formatKeySequence,
  parseKeySequence,
  withModifiers,
  type KeySequence,
  type KeyStroke,
} from "./keys";

export type KeyTarget = { kind: "command"; command: string } | { kind: "prefix"; keymap: Keymap };
export type KeyLookup = KeyTarget | { kind: "unbound" };

export interface KeyBinding {
  key: KeyStroke;
  keys: KeySequence;
  target: KeyTarget;
}

const unbound: KeyLookup = { kind: "unbound" };

export class Keymap {
  private readonly bindings = new Map<KeyStroke, KeyTarget>();
  private madeForAPrefix = false;

  constructor(
    readonly name: string,
    readonly parent?: Keymap,
  ) {}

  bind(keys: KeySequence | string, command: string): void {
    this.setTarget(keys, { kind: "command", command });
  }

  bindKeymap(keys: KeySequence | string, keymap: Keymap): void {
    this.setTarget(keys, { kind: "prefix", keymap });
  }

  unbind(keys: KeySequence | string): void {
    const [first, ...rest] = normalizedSequence(keys);
    if (first === undefined) return;
    if (rest.length === 0) {
      this.bindings.delete(first);
      return;
    }
    const own = this.bindings.get(first);
    if (own?.kind !== "prefix") return;
    own.keymap.unbind(rest);
    if (own.keymap.madeForAPrefix && own.keymap.bindings.size === 0) this.bindings.delete(first);
  }

  lookup(keys: KeySequence): KeyLookup {
    if (keys.length === 0) return unbound;
    let keymap: Keymap = this;
    for (const [index, stroke] of keys.entries()) {
      const target = keymap.targetOf(stroke);
      if (target === undefined) return unbound;
      if (index === keys.length - 1) return target;
      if (target.kind === "command") return unbound;
      keymap = target.keymap;
    }
    return unbound;
  }

  entries(): KeyBinding[] {
    return [...this.bindings].flatMap(([stroke, target]): KeyBinding[] =>
      target.kind === "command"
        ? [{ key: stroke, keys: [stroke], target }]
        : target.keymap.entries().map((entry) => ({ ...entry, keys: [stroke, ...entry.keys] })),
    );
  }

  targetOf(stroke: KeyStroke): KeyTarget | undefined {
    return mergedTarget([this.bindings.get(stroke), this.parent?.targetOf(stroke)]);
  }

  strokes(): KeyStroke[] {
    return unique([...this.bindings.keys(), ...(this.parent?.strokes() ?? [])]);
  }

  private setTarget(keys: KeySequence | string, target: KeyTarget): void {
    const sequence = normalizedSequence(keys);
    const last = sequence.at(-1);
    if (last === undefined) throw new Error("Cannot bind an empty key sequence");
    const prefixes = sequence.slice(0, -1);
    if (target.kind === "prefix" && target.keymap.reaches(this.deepestOwnKeymap(prefixes)))
      throw new Error(`${target.keymap.name} would lead back to itself`);
    prefixes
      .reduce<Keymap>((map, stroke) => map.ownPrefixCreatingIt(stroke), this)
      .bindings.set(last, target);
  }

  private deepestOwnKeymap([stroke, ...rest]: KeySequence): Keymap {
    const own = stroke === undefined ? undefined : this.bindings.get(stroke);
    return own?.kind === "prefix" ? own.keymap.deepestOwnKeymap(rest) : this;
  }

  private reaches(other: Keymap): boolean {
    if (this === other || this.parent?.reaches(other)) return true;
    return [...this.bindings.values()].some(
      (target) => target.kind === "prefix" && target.keymap.reaches(other),
    );
  }

  private ownPrefixCreatingIt(stroke: KeyStroke): Keymap {
    const own = this.bindings.get(stroke);
    if (own?.kind === "prefix") return own.keymap;
    const keymap = new Keymap(`${this.name} ${stroke}`);
    keymap.madeForAPrefix = true;
    this.bindings.set(stroke, { kind: "prefix", keymap });
    return keymap;
  }
}

export function lookupKey(keymaps: readonly Keymap[], keys: KeySequence): KeyLookup {
  if (keys.length === 0 || keymaps.length === 0) return unbound;
  const asWritten = new ComposedKeymap(keymaps).lookup(keys);
  if (asWritten.kind !== "unbound") return asWritten;
  return lookupWithEscapeAsMeta(keymaps, keys) ?? lookupTrailingEscape(keymaps, keys) ?? unbound;
}

export function keysAsBound(keymaps: readonly Keymap[], keys: KeySequence): KeySequence {
  if (new ComposedKeymap(keymaps).lookup(keys).kind !== "unbound") return keys;
  const rewritten = readingsWithEscapeAsMeta(keys).find(
    (reading) => lookupKey(keymaps, reading).kind !== "unbound",
  );
  return rewritten === undefined ? keys : keysAsBound(keymaps, rewritten);
}

export function bindingsAfter(keymaps: readonly Keymap[], prefix: KeySequence): KeyBinding[] {
  const keymap = keymapAfter(keymaps, prefix);
  if (keymap === undefined) return [];
  return keymap
    .strokes()
    .flatMap((stroke): KeyBinding[] => {
      const target = keymap.targetOf(stroke);
      return target === undefined ? [] : [{ key: stroke, keys: [...prefix, stroke], target }];
    })
    .sort((left, right) => compareStrokesForPeople(left.key, right.key));
}

export function whereIs(keymaps: readonly Keymap[], command: string): KeySequence[] {
  return sequencesReaching(new ComposedKeymap(keymaps), [], command).sort(
    (left, right) => left.length - right.length,
  );
}

class ComposedKeymap extends Keymap {
  constructor(private readonly keymaps: readonly Keymap[]) {
    super(keymaps.map((keymap) => keymap.name).join("+"));
  }

  override bind(): void {
    throw new Error("A composed keymap is read-only");
  }

  override unbind(): void {
    throw new Error("A composed keymap is read-only");
  }

  override entries(): KeyBinding[] {
    return [];
  }

  override targetOf(stroke: KeyStroke): KeyTarget | undefined {
    return mergedTarget(this.keymaps.map((keymap) => keymap.targetOf(stroke)));
  }

  override strokes(): KeyStroke[] {
    return unique(this.keymaps.flatMap((keymap) => keymap.strokes()));
  }
}

class MetaKeysAfterEscape extends Keymap {
  constructor(private readonly source: Keymap) {
    super(`${source.name} ESC`);
  }

  override bind(): void {
    throw new Error("The keymap after ESC is read-only");
  }

  override unbind(): void {
    throw new Error("The keymap after ESC is read-only");
  }

  override entries(): KeyBinding[] {
    return [];
  }

  override targetOf(stroke: KeyStroke): KeyTarget | undefined {
    return this.source.targetOf(withMeta(stroke));
  }

  override strokes(): KeyStroke[] {
    return this.source.strokes().flatMap((stroke) => {
      const withoutMeta = strokeWithoutMeta(stroke);
      return withoutMeta === undefined ? [] : [withoutMeta];
    });
  }
}

function mergedTarget(targets: readonly (KeyTarget | undefined)[]): KeyTarget | undefined {
  const first = targets.find((target) => target !== undefined);
  if (first?.kind !== "prefix") return first;
  const prefixMaps = targets.flatMap((target) =>
    target?.kind === "prefix" ? [target.keymap] : [],
  );
  return prefixMaps.length === 1
    ? first
    : { kind: "prefix", keymap: new ComposedKeymap(prefixMaps) };
}

function lookupWithEscapeAsMeta(
  keymaps: readonly Keymap[],
  keys: KeySequence,
): KeyLookup | undefined {
  for (const reading of readingsWithEscapeAsMeta(keys)) {
    const found = lookupKey(keymaps, reading);
    if (found.kind !== "unbound") return found;
  }
  return undefined;
}

function readingsWithEscapeAsMeta(keys: KeySequence): KeySequence[] {
  return keys
    .slice(0, -1)
    .flatMap((stroke, index) =>
      stroke === "ESC"
        ? [[...keys.slice(0, index), withMeta(keys[index + 1]!), ...keys.slice(index + 2)]]
        : [],
    );
}

function lookupTrailingEscape(
  keymaps: readonly Keymap[],
  keys: KeySequence,
): KeyLookup | undefined {
  if (keys.at(-1) !== "ESC") return undefined;
  const before = keymapAfter(keymaps, keys.slice(0, -1));
  if (before === undefined) return undefined;
  const afterEscape = new MetaKeysAfterEscape(before);
  return afterEscape.strokes().length === 0 ? undefined : { kind: "prefix", keymap: afterEscape };
}

function keymapAfter(keymaps: readonly Keymap[], prefix: KeySequence): Keymap | undefined {
  if (keymaps.length === 0) return undefined;
  if (prefix.length === 0) return new ComposedKeymap(keymaps);
  const found = lookupKey(keymaps, prefix);
  return found.kind === "prefix" ? found.keymap : undefined;
}

function sequencesReaching(keymap: Keymap, prefix: KeySequence, command: string): KeySequence[] {
  return bindingsOf(keymap, prefix).flatMap(({ keys, target }) => {
    if (target.kind === "prefix") return sequencesReaching(target.keymap, keys, command);
    return target.command === command ? [keys] : [];
  });
}

function bindingsOf(keymap: Keymap, prefix: KeySequence): KeyBinding[] {
  return keymap
    .strokes()
    .sort(compareStrokesForPeople)
    .flatMap((stroke): KeyBinding[] => {
      const target = keymap.targetOf(stroke);
      return target === undefined ? [] : [{ key: stroke, keys: [...prefix, stroke], target }];
    });
}

function compareStrokesForPeople(left: KeyStroke, right: KeyStroke): number {
  return (
    groupForPeople(left) - groupForPeople(right) ||
    compareText(baseOf(left).toLowerCase(), baseOf(right).toLowerCase()) ||
    compareText(left, right)
  );
}

function groupForPeople(stroke: KeyStroke): number {
  if (stroke.startsWith("C-")) return 0;
  if (stroke.startsWith("M-")) return 1;
  if ([...baseOf(stroke)].length > 1) return 2;
  return 3;
}

function baseOf(stroke: KeyStroke): string {
  return stroke.replace(/^(?:[CMSs]-(?=.))+/, "");
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  return left > right ? 1 : 0;
}

function withMeta(stroke: KeyStroke): KeyStroke {
  return withModifiers(stroke, { control: false, meta: true });
}

function strokeWithoutMeta(stroke: KeyStroke): KeyStroke | undefined {
  if (stroke.startsWith("M-")) return normalizedSequence(stroke.slice(2))[0];
  if (stroke.startsWith("C-M-")) return normalizedSequence("C-" + stroke.slice(4))[0];
  return undefined;
}

function normalizedSequence(keys: KeySequence | string): KeySequence {
  return parseKeySequence(typeof keys === "string" ? keys : formatKeySequence(keys));
}

function unique(strokes: readonly KeyStroke[]): KeyStroke[] {
  return [...new Set(strokes)];
}

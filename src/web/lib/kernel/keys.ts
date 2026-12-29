export type KeyStroke = string;
export type KeySequence = readonly KeyStroke[];

export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
}

export interface StickyModifiers {
  control: boolean;
  meta: boolean;
}

interface StrokeParts {
  control: boolean;
  meta: boolean;
  shift: boolean;
  super: boolean;
  base: string;
}

export function parseKeySequence(text: string): KeySequence {
  return text
    .split(/\s+/)
    .filter((word) => word !== "")
    .map((word) => formatParts(parseKeyStroke(word)));
}

export function formatKeySequence(keys: KeySequence): string {
  return keys.join(" ");
}

export function keyStrokeOfEvent(event: KeyEventLike): KeyStroke | undefined {
  if (event.isComposing) return undefined;
  const base = baseOfEvent(event);
  if (base === undefined) return undefined;
  const control = event.ctrlKey;
  const meta = event.altKey;
  const isSuper = event.metaKey;
  if (isNamedKey(base)) {
    return formatParts({ control, meta, shift: event.shiftKey, super: isSuper, base });
  }
  if (isLetter(base) && (control || meta || isSuper)) {
    return formatParts({
      control,
      meta,
      shift: event.shiftKey,
      super: isSuper,
      base: base.toLowerCase(),
    });
  }
  return formatParts({ control, meta, shift: false, super: isSuper, base });
}

export function keyStrokeOfCharacter(character: string, modifiers: StickyModifiers): KeyStroke {
  return withModifiers(strokeOfCharacter(character), modifiers);
}

export function withModifiers(stroke: KeyStroke, modifiers: StickyModifiers): KeyStroke {
  const parts = parseKeyStroke(stroke);
  return formatParts(
    normalized({
      ...parts,
      control: parts.control || modifiers.control,
      meta: parts.meta || modifiers.meta,
    }),
  );
}

export type CursorKeyMode = "normal" | "application";

export function terminalBytesOfKeyStroke(
  stroke: KeyStroke,
  cursorKeyMode: CursorKeyMode = "normal",
): string | undefined {
  const parts = parseKeyStroke(stroke);
  if (parts.super) return undefined;
  const cursorKey = cursorKeyFinals[parts.base];
  if (cursorKey !== undefined) return cursorKeyBytes(cursorKey, parts, cursorKeyMode);
  if (parts.meta) {
    const rest = terminalBytesOfParts({ ...parts, meta: false });
    return rest === undefined ? undefined : "\x1b" + rest;
  }
  return terminalBytesOfParts(parts);
}

export function isPrintable(stroke: KeyStroke): boolean {
  if (stroke === "SPC") return true;
  return isSingleCharacter(stroke) && !isModifierPrefixed(stroke);
}

const modifierLetters = new Set(["C", "M", "S", "s"]);

function parseKeyStroke(text: string): StrokeParts {
  const parts: StrokeParts = {
    control: false,
    meta: false,
    shift: false,
    super: false,
    base: text,
  };
  while (parts.base.length > 2 && parts.base[1] === "-" && modifierLetters.has(parts.base[0]!)) {
    setModifier(parts, parts.base[0]!);
    parts.base = parts.base.slice(2);
  }
  if (!isSingleCharacter(parts.base) && !isNamedKey(parts.base)) {
    throw new Error(`Malformed key: ${text}`);
  }
  return normalized(parts);
}

function setModifier(parts: StrokeParts, letter: string): void {
  if (letter === "C") parts.control = true;
  if (letter === "M") parts.meta = true;
  if (letter === "S") parts.shift = true;
  if (letter === "s") parts.super = true;
}

function normalized(parts: StrokeParts): StrokeParts {
  if (!isLetter(parts.base)) return parts;
  const isUpperCase = parts.base !== parts.base.toLowerCase();
  if (parts.control || parts.meta || parts.super) {
    return isUpperCase ? { ...parts, shift: true, base: parts.base.toLowerCase() } : parts;
  }
  return parts.shift ? { ...parts, shift: false, base: parts.base.toUpperCase() } : parts;
}

function formatParts(parts: StrokeParts): KeyStroke {
  return (
    (parts.control ? "C-" : "") +
    (parts.meta ? "M-" : "") +
    (parts.shift ? "S-" : "") +
    (parts.super ? "s-" : "") +
    parts.base
  );
}

function isModifierPrefixed(stroke: KeyStroke): boolean {
  return stroke.length > 2 && stroke[1] === "-" && modifierLetters.has(stroke[0]!);
}

function isSingleCharacter(text: string): boolean {
  return [...text].length === 1;
}

function isLetter(text: string): boolean {
  return isSingleCharacter(text) && text.toLowerCase() !== text.toUpperCase();
}

const plainNamedKeys = new Set(["RET", "TAB", "SPC", "ESC", "DEL"]);
const functionKeyNames = Array.from({ length: 12 }, (_, index) => `f${index + 1}`);
const angleNamedKeys = new Set(
  [
    "delete",
    "up",
    "down",
    "left",
    "right",
    "home",
    "end",
    "prior",
    "next",
    "insert",
    ...functionKeyNames,
  ].map((name) => `<${name}>`),
);

function isNamedKey(text: string): boolean {
  return plainNamedKeys.has(text) || angleNamedKeys.has(text);
}

function strokeOfCharacter(character: string): KeyStroke {
  if (character === " ") return "SPC";
  if (character === "\n" || character === "\r") return "RET";
  if (character === "\t") return "TAB";
  return character;
}

const namedKeysOfEventKey: Record<string, KeyStroke> = {
  " ": "SPC",
  Enter: "RET",
  Tab: "TAB",
  Escape: "ESC",
  Backspace: "DEL",
  Delete: "<delete>",
  ArrowUp: "<up>",
  ArrowDown: "<down>",
  ArrowLeft: "<left>",
  ArrowRight: "<right>",
  Home: "<home>",
  End: "<end>",
  PageUp: "<prior>",
  PageDown: "<next>",
  Insert: "<insert>",
  ...Object.fromEntries(functionKeyNames.map((name) => [name.toUpperCase(), `<${name}>`])),
};

const usLayoutCharacters: Record<string, readonly [string, string]> = {
  Digit1: ["1", "!"],
  Digit2: ["2", "@"],
  Digit3: ["3", "#"],
  Digit4: ["4", "$"],
  Digit5: ["5", "%"],
  Digit6: ["6", "^"],
  Digit7: ["7", "&"],
  Digit8: ["8", "*"],
  Digit9: ["9", "("],
  Digit0: ["0", ")"],
  Minus: ["-", "_"],
  Equal: ["=", "+"],
  BracketLeft: ["[", "{"],
  BracketRight: ["]", "}"],
  Backslash: ["\\", "|"],
  Semicolon: [";", ":"],
  Quote: ["'", '"'],
  Backquote: ["`", "~"],
  Comma: [",", "<"],
  Period: [".", ">"],
  Slash: ["/", "?"],
};

function baseOfEvent(event: KeyEventLike): string | undefined {
  const named = namedKeysOfEventKey[event.key];
  if (named !== undefined) return named;
  if (event.altKey) {
    const fromCode = characterOfCode(event.code, event.shiftKey);
    if (fromCode !== undefined) return fromCode;
  }
  return isSingleCharacter(event.key) ? event.key : undefined;
}

function characterOfCode(code: string, shifted: boolean): string | undefined {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter !== undefined) return shifted ? letter : letter.toLowerCase();
  const pair = usLayoutCharacters[code];
  if (pair === undefined) return undefined;
  return shifted ? pair[1] : pair[0];
}

const controlPunctuationBytes: Record<string, number> = {
  "@": 0,
  "[": 27,
  "\\": 28,
  "]": 29,
  "^": 30,
  _: 31,
};

const namedKeyBytes: Record<string, string> = {
  RET: "\r",
  TAB: "\t",
  SPC: " ",
  ESC: "\x1b",
  DEL: "\x7f",
  "<prior>": "\x1b[5~",
  "<next>": "\x1b[6~",
  "<delete>": "\x1b[3~",
  "<insert>": "\x1b[2~",
  "<f1>": "\x1bOP",
  "<f2>": "\x1bOQ",
  "<f3>": "\x1bOR",
  "<f4>": "\x1bOS",
  "<f5>": "\x1b[15~",
  "<f6>": "\x1b[17~",
  "<f7>": "\x1b[18~",
  "<f8>": "\x1b[19~",
  "<f9>": "\x1b[20~",
  "<f10>": "\x1b[21~",
  "<f11>": "\x1b[23~",
  "<f12>": "\x1b[24~",
};

function terminalBytesOfParts(parts: StrokeParts): string | undefined {
  if (parts.control) return parts.shift ? undefined : controlBytes(parts.base);
  if (parts.shift) return parts.base === "TAB" ? "\x1b[Z" : undefined;
  return namedKeyBytes[parts.base] ?? (isNamedKey(parts.base) ? undefined : parts.base);
}

const cursorKeyFinals: Record<string, string> = {
  "<up>": "A",
  "<down>": "B",
  "<right>": "C",
  "<left>": "D",
  "<home>": "H",
  "<end>": "F",
};

function cursorKeyBytes(final: string, parts: StrokeParts, mode: CursorKeyMode): string {
  const modifier = 1 + (parts.shift ? 1 : 0) + (parts.meta ? 2 : 0) + (parts.control ? 4 : 0);
  if (modifier > 1) return `\x1b[1;${modifier}${final}`;
  return mode === "application" ? `\x1bO${final}` : `\x1b[${final}`;
}

function controlBytes(base: string): string | undefined {
  if (base === "SPC") return "\x00";
  if (/^[a-z]$/.test(base)) return String.fromCharCode(base.charCodeAt(0) - 96);
  const byte = controlPunctuationBytes[base];
  return byte === undefined ? undefined : String.fromCharCode(byte);
}

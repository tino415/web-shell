export type BarKey =
  | "Escape"
  | "Tab"
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Home"
  | "End"
  | "PageUp"
  | "PageDown"
  | "Enter";

export type PagerKey = "q" | "Space" | "ArrowUp" | "ArrowDown" | "Enter";

export interface Modifiers {
  ctrl: boolean;
  alt: boolean;
}

export const noModifiers: Modifiers = { ctrl: false, alt: false };

export const ctrlC = "\x03";
export const ctrlD = "\x04";

export function sequenceForKey(
  key: BarKey,
  modifiers: Modifiers,
  applicationCursor: boolean,
): string {
  const modifierCode = 1 + (modifiers.alt ? 2 : 0) + (modifiers.ctrl ? 4 : 0);
  const modified = modifierCode > 1;
  switch (key) {
    case "Escape":
      return modifiers.alt ? "\x1b\x1b" : "\x1b";
    case "Tab":
      return modifiers.alt ? "\x1b\t" : "\t";
    case "Enter":
      return modifiers.alt ? "\x1b\r" : "\r";
    case "PageUp":
      return modified ? `\x1b[5;${modifierCode}~` : "\x1b[5~";
    case "PageDown":
      return modified ? `\x1b[6;${modifierCode}~` : "\x1b[6~";
    default: {
      const final = cursorFinals[key];
      if (modified) return `\x1b[1;${modifierCode}${final}`;
      return applicationCursor ? `\x1bO${final}` : `\x1b[${final}`;
    }
  }
}

export function sequenceForPagerKey(key: PagerKey, applicationCursor: boolean): string {
  if (key === "q") return "q";
  if (key === "Space") return " ";
  return sequenceForKey(key, noModifiers, applicationCursor);
}

const cursorFinals = {
  ArrowUp: "A",
  ArrowDown: "B",
  ArrowRight: "C",
  ArrowLeft: "D",
  Home: "H",
  End: "F",
} as const;

export function applyModifiers(typed: string, modifiers: Modifiers): string {
  const [first = "", ...rest] = typed;
  const withCtrl = modifiers.ctrl ? controlCharacter(first) + rest.join("") : typed;
  return modifiers.alt ? "\x1b" + withCtrl : withCtrl;
}

function controlCharacter(char: string): string {
  if (char === "?") return "\x7f";
  if (char === " ") return "\x00";
  const code = char.toUpperCase().charCodeAt(0);
  if (code >= 0x40 && code <= 0x5f) return String.fromCharCode(code & 0x1f);
  return char;
}

import type { KeyStroke } from "../kernel";

export function pressOnThePage(stroke: KeyStroke): boolean {
  const target = document.activeElement ?? document.body;
  return !target.dispatchEvent(
    new KeyboardEvent("keydown", { ...keyOf(stroke), bubbles: true, cancelable: true }),
  );
}

function keyOf(stroke: KeyStroke): KeyboardEventInit {
  const [, modifiers = "", key = stroke] = /^((?:[CM]-)*)(.+)$/s.exec(stroke) ?? [];
  return { key, ctrlKey: modifiers.includes("C-"), altKey: modifiers.includes("M-") };
}

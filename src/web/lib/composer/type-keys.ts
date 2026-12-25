export type KeyAction =
  "complete" | "complete-back" | "run" | "older" | "newer" | "close-menu" | "search-history";

type PressedKey = Pick<
  KeyboardEvent,
  "key" | "shiftKey" | "ctrlKey" | "altKey" | "metaKey" | "isComposing"
>;

type EditedText = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd">;

export function keyAction(event: PressedKey, text: EditedText): KeyAction | null {
  if (event.isComposing || event.altKey || event.metaKey) return null;
  if (event.ctrlKey) return event.key.toLowerCase() === "r" ? "search-history" : null;
  switch (event.key) {
    case "Tab":
      if (text.value === "") return null;
      return event.shiftKey ? "complete-back" : "complete";
    case "Enter":
      return "run";
    case "ArrowUp":
      return isOnTheFirstRow(text) ? "older" : null;
    case "ArrowDown":
      return isOnTheLastRow(text) ? "newer" : null;
    case "Escape":
      return "close-menu";
    default:
      return null;
  }
}

function isOnTheFirstRow({ value, selectionStart }: EditedText): boolean {
  return !value.slice(0, selectionStart).includes("\n");
}

function isOnTheLastRow({ value, selectionEnd }: EditedText): boolean {
  return !value.slice(selectionEnd).includes("\n");
}

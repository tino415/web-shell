export type KeyAction =
  "complete" | "complete-back" | "run" | "older" | "newer" | "close-menu" | "search-history";

type PressedKey = Pick<
  KeyboardEvent,
  "key" | "shiftKey" | "ctrlKey" | "altKey" | "metaKey" | "isComposing"
>;

export function keyAction(event: PressedKey, line: string): KeyAction | null {
  if (event.isComposing || event.altKey || event.metaKey) return null;
  if (event.ctrlKey) return event.key.toLowerCase() === "r" ? "search-history" : null;
  switch (event.key) {
    case "Tab":
      if (line === "") return null;
      return event.shiftKey ? "complete-back" : "complete";
    case "Enter":
      return "run";
    case "ArrowUp":
      return "older";
    case "ArrowDown":
      return "newer";
    case "Escape":
      return "close-menu";
    default:
      return null;
  }
}

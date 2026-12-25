const mostRows = 5;

type FieldInput = Event & { currentTarget: HTMLTextAreaElement };

export function rowsFor(text: string): number {
  return Math.min(text.split("\n").length, mostRows);
}

export function dropLastPastedBreak(event: FieldInput): void {
  if (!(event instanceof InputEvent) || event.inputType !== "insertFromPaste") return;
  const field = event.currentTarget;
  const caret = field.selectionStart;
  const kept = field.value.slice(0, caret).replace(/\n+$/, "");
  field.setRangeText("", kept.length, caret, "end");
}

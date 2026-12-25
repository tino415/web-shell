const mostRows = 5;

type FieldInput = Event & { currentTarget: HTMLTextAreaElement };

export function rowsFor(text: string): number {
  return Math.min(text.split("\n").length, mostRows);
}

export function dropLastPastedBreak(event: FieldInput): void {
  if (!(event instanceof InputEvent) || event.inputType !== "insertFromPaste") return;
  const field = event.currentTarget;
  const caret = field.selectionStart;
  field.setRangeText("", caret - breaksAtTheEndOf(event.data ?? ""), caret, "end");
}

function breaksAtTheEndOf(text: string): number {
  const breaks = /[\r\n]*$/.exec(text)![0];
  return breaks.replaceAll("\r\n", "\n").length;
}

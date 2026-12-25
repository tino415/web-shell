const highlightName = "picked-word";

export function showPickedWord(range: Range): void {
  globalThis.CSS?.highlights?.set(highlightName, new Highlight(range));
}

export function clearPickedWord(): void {
  globalThis.CSS?.highlights?.delete(highlightName);
}

export function clearPickedWordIn(element: HTMLElement): void {
  const lit = [...(globalThis.CSS?.highlights?.get(highlightName) ?? [])];
  if (lit.some((range) => element.contains(range.startContainer))) clearPickedWord();
}

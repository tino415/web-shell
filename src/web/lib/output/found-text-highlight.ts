const highlightName = "found-text";

export function showFoundText(range: Range): void {
  globalThis.CSS?.highlights?.set(highlightName, new Highlight(range));
}

export function clearFoundTextIn(element: HTMLElement): void {
  const lit = [...(globalThis.CSS?.highlights?.get(highlightName) ?? [])];
  if (lit.some((range) => element.contains(range.startContainer))) {
    globalThis.CSS?.highlights?.delete(highlightName);
  }
}

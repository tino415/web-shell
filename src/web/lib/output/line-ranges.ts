const tapSlackPx = 6;

export function offsetInLineAt(line: HTMLElement, x: number, y: number): number | undefined {
  const caret = caretAt(x, y);
  if (caret === undefined || !line.contains(caret.node)) return undefined;
  const before = document.createRange();
  before.selectNodeContents(line);
  before.setEnd(caret.node, caret.offset);
  return before.toString().length;
}

export function rangeOfLineText(line: HTMLElement, start: number, end: number): Range {
  const range = document.createRange();
  const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let seen = 0;
  let startIsSet = false;
  for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
    const length = node.nodeValue?.length ?? 0;
    if (!startIsSet && start < seen + length) {
      range.setStart(node, start - seen);
      startIsSet = true;
    }
    if (startIsSet && end <= seen + length) {
      range.setEnd(node, end - seen);
      break;
    }
    seen += length;
  }
  return range;
}

export function indexOfBoxAt(range: Range, x: number, y: number): number {
  return [...range.getClientRects()].findIndex(
    (box) =>
      x >= box.left - tapSlackPx &&
      x <= box.right + tapSlackPx &&
      y >= box.top - tapSlackPx &&
      y <= box.bottom + tapSlackPx,
  );
}

interface Caret {
  node: Node;
  offset: number;
}

function caretAt(x: number, y: number): Caret | undefined {
  const position = document.caretPositionFromPoint?.(x, y);
  if (position) return { node: position.offsetNode, offset: position.offset };
  const range = document.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : undefined;
}

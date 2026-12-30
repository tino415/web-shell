import type { ChangeSpec, Text } from "@codemirror/state";

export function lineChanges(before: Text, after: Text): ChangeSpec[] {
  const tail = sameLinesAtTheEnd(before, after);
  const paired = Math.min(before.lines, after.lines) - tail;
  return [...changesInPairs(before, after, paired), ...linesLeftOver(before, after, paired, tail)];
}

function sameLinesAtTheEnd(before: Text, after: Text): number {
  const shorter = Math.min(before.lines, after.lines);
  let same = 0;
  while (
    same < shorter &&
    before.line(before.lines - same).text === after.line(after.lines - same).text
  ) {
    same++;
  }
  return same;
}

function changesInPairs(before: Text, after: Text, paired: number): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (let number = 1; number <= paired; number++) {
    const old = before.line(number);
    const changed = after.line(number);
    if (changed.text === old.text) continue;
    const start = sameAtTheStart(old.text, changed.text);
    const end = sameAtTheEnd(old.text.slice(start), changed.text.slice(start));
    const insert = after.slice(changed.from + start, changed.to - end);
    changes.push({ from: old.from + start, to: old.to - end, insert });
  }
  return changes;
}

function sameAtTheStart(before: string, after: string): number {
  let same = 0;
  while (same < before.length && before[same] === after[same]) same++;
  return splitsACharacter(before, same) || splitsACharacter(after, same) ? same - 1 : same;
}

function sameAtTheEnd(before: string, after: string): number {
  const shorter = Math.min(before.length, after.length);
  let same = 0;
  while (same < shorter && before.at(-1 - same) === after.at(-1 - same)) same++;
  const splits = [before, after].some((text) => splitsACharacter(text, text.length - same));
  return splits ? same - 1 : same;
}

function splitsACharacter(text: string, position: number): boolean {
  return /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(text.slice(position - 1, position + 1));
}

function linesLeftOver(before: Text, after: Text, paired: number, tail: number): ChangeSpec[] {
  if (before.lines === after.lines) return [];
  const { from, to } = middle(before, paired, tail);
  const inserted = middle(after, paired, tail);
  return [{ from, to, insert: after.slice(inserted.from, inserted.to) }];
}

function middle(text: Text, paired: number, tail: number): { from: number; to: number } {
  if (paired === 0) return { from: 0, to: text.line(text.lines - tail + 1).from };
  return { from: text.line(paired).to, to: text.line(text.lines - tail).to };
}

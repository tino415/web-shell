export const closestRailMarks = 12;
export const entriesThatSplitALetter = 8;

export interface RailMark {
  text: string;
  index: number;
}

interface PrefixGroup extends RailMark {
  count: number;
}

export function inLetterOrder<Item extends { label: string }>(items: readonly Item[]): Item[] {
  return [...items].sort(
    (a, b) =>
      byCodeUnits(a.label.toLowerCase(), b.label.toLowerCase()) || byCodeUnits(a.label, b.label),
  );
}

export function railMarks<Item extends { label: string }>(
  sorted: readonly Item[],
  heightOf: (index: number) => number,
): RailMark[] {
  const initials = groupsByPrefix(sorted, 1);
  const split = new Set(
    initials.filter(({ count }) => count >= entriesThatSplitALetter).map(({ text }) => text),
  );
  const marks: RailMark[] = initialsKeptApart(initials, heightOf);
  const isClear = ({ index }: RailMark) =>
    marks.every((mark) => Math.abs(heightOf(mark.index) - heightOf(index)) >= closestRailMarks);
  for (const { text, index } of largestFirst(groupsByPrefix(sorted, 2))) {
    const [initial, second] = text;
    if (second === undefined || !split.has(initial!)) continue;
    if (isClear({ text, index })) marks.push({ text, index });
  }
  return marks.sort((a, b) => a.index - b.index);
}

function initialsKeptApart(
  initials: readonly PrefixGroup[],
  heightOf: (index: number) => number,
): RailMark[] {
  const kept: RailMark[] = [];
  for (const { text, index } of initials) {
    const last = kept.at(-1);
    if (last !== undefined && heightOf(index) - heightOf(last.index) < closestRailMarks) continue;
    kept.push({ text: text.toUpperCase(), index });
  }
  return kept;
}

function groupsByPrefix(sorted: readonly { label: string }[], length: number): PrefixGroup[] {
  const groups: PrefixGroup[] = [];
  sorted.forEach(({ label }, index) => {
    const text = [...label.toLowerCase()].slice(0, length).join("");
    const last = groups.at(-1);
    if (last?.text === text) last.count += 1;
    else groups.push({ text, index, count: 1 });
  });
  return groups;
}

function largestFirst(groups: readonly PrefixGroup[]): PrefixGroup[] {
  return [...groups].sort((a, b) => b.count - a.count);
}

function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

import type { BrowsedEntry } from "../../../shared/files";

export interface Ending {
  ending: string;
  count: number;
}

const offeredAtMost = 12;

export function mostFrequent(endings: Ending[], picked: string | undefined): Ending[] {
  return endings.filter(({ ending }, index) => index < offeredAtMost || ending === picked);
}

export function endingsOf(entries: BrowsedEntry[], picked: string | undefined): Ending[] {
  const counts = new Map<string, number>(picked === undefined ? [] : [[picked, 0]]);
  for (const entry of entries) {
    const ending = entry.kind === "directory" ? undefined : endingOf(entry.name);
    if (ending !== undefined) counts.set(ending, (counts.get(ending) ?? 0) + 1);
  }
  return [...counts].map(([ending, count]) => ({ ending, count })).sort(byCountThenName);
}

export function endingOf(name: string): string | undefined {
  const dot = name.lastIndexOf(".");
  const isInside = dot > 0 && dot < name.length - 1;
  return isInside ? name.slice(dot).toLowerCase() : undefined;
}

const byName = new Intl.Collator();

function byCountThenName(a: Ending, b: Ending): number {
  return b.count - a.count || byName.compare(a.ending, b.ending);
}

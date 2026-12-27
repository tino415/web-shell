import { inLetterOrder } from "./letter-order";

export interface Listed<Item> {
  items: Item[];
  leftOut: number;
}

export function listed<Item extends { label: string; usual?: true }>(
  offered: readonly Item[],
  fitting: number,
): Listed<Item> {
  const kept = offered.length <= fitting ? offered : mostUseful(offered).slice(0, fitting);
  return { items: inLetterOrder(kept), leftOut: offered.length - kept.length };
}

function mostUseful<Item extends { usual?: true }>(offered: readonly Item[]): readonly Item[] {
  const usual = offered.filter((item) => item.usual);
  return usual.length > 0 ? usual : offered;
}

import { endedWell, type LineEnd } from "./change-outcome";

export type Carrying = "move" | "copy";
export type Whereabouts = "went" | "stayed" | "inBoth" | "inNeither";
export type AfterDelete = "gone" | "stillHere";

interface NamesAfterwards {
  from: ReadonlySet<string>;
  to: ReadonlySet<string>;
}

export function whereEachIs(
  names: readonly string[],
  { from, to }: NamesAfterwards,
): Map<string, Whereabouts> {
  return new Map(names.map((name) => [name, whereabouts(from.has(name), to.has(name))]));
}

export function whatIsLeft(
  names: readonly string[],
  namesAfterwards: ReadonlySet<string>,
): Map<string, AfterDelete> {
  return new Map(names.map((name) => [name, namesAfterwards.has(name) ? "stillHere" : "gone"]));
}

export function hasArrived(carrying: Carrying, where: Whereabouts): boolean {
  return where === "went" || (carrying === "copy" && where === "inBoth");
}

export function isAllDone(
  carrying: Carrying,
  whereabouts: ReadonlyMap<string, Whereabouts>,
  end: LineEnd,
): boolean {
  const allArrived = [...whereabouts.values()].every((where) => hasArrived(carrying, where));
  return allArrived && (carrying === "move" || endedWell(end));
}

function whereabouts(isInTheOld: boolean, isInTheNew: boolean): Whereabouts {
  if (isInTheOld) return isInTheNew ? "inBoth" : "stayed";
  return isInTheNew ? "went" : "inNeither";
}

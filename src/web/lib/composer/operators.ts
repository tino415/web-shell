import type { ChipRole } from "./chips";

export interface OperatorKey {
  text: string;
  name: string;
}

export const operatorKeys: readonly OperatorKey[] = [
  { text: "|", name: "Pipe" },
  { text: "&&", name: "And then" },
  { text: ";", name: "Then" },
  { text: ">", name: "Write to file" },
  { text: ">>", name: "Append to file" },
];

const operatorSwaps = ["|", "&&", "||", ";", "&"];
const redirectSwaps = [">", ">>", "<", "2>", "&>"];

export function swapsFor(role: ChipRole, current: string): string[] {
  const swaps = role === "operator" ? operatorSwaps : role === "redirect" ? redirectSwaps : [];
  return swaps.filter((text) => text !== current);
}

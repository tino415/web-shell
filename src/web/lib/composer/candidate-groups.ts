import type { Candidate, CandidateKind } from "../../../shared/completion";

export const kindOrder = [
  "subcommand",
  "command",
  "flag",
  "directory",
  "file",
  "variable",
  "host",
  "value",
] as const satisfies readonly CandidateKind[];

export const groupTitles: Record<CandidateKind, string> = {
  subcommand: "Subcommands",
  command: "Commands",
  flag: "Flags",
  directory: "Directories",
  file: "Files",
  variable: "Variables",
  host: "Hosts",
  value: "Values",
};

export const shownBeforeMore = 12;

export interface CandidateGroup {
  kind: CandidateKind;
  title: string;
  count: number;
  shown: Candidate[];
  hiddenCount: number;
  collapsible: boolean;
  collapsed: boolean;
}

export interface GroupingChoices {
  expanded: ReadonlySet<CandidateKind>;
  showingAll: ReadonlySet<CandidateKind>;
  typed: string;
}

export function groupCandidates(
  candidates: readonly Candidate[],
  choices: GroupingChoices,
): CandidateGroup[] {
  const present = kindOrder
    .map((kind) => ({ kind, members: candidates.filter((candidate) => candidate.kind === kind) }))
    .filter(({ members }) => members.length > 0);
  return present.map(({ kind, members }) => {
    const collapsible = kind === "flag" && present.length > 1;
    const collapsed = collapsible && !flagsWanted(choices);
    const limit = collapsed ? 0 : choices.showingAll.has(kind) ? Infinity : shownBeforeMore;
    const shown = members.slice(0, limit);
    return {
      kind,
      title: groupTitles[kind],
      count: members.length,
      shown,
      hiddenCount: collapsed ? 0 : members.length - shown.length,
      collapsible,
      collapsed,
    };
  });
}

export function inGroupOrder(candidates: readonly Candidate[]): Candidate[] {
  return kindOrder.flatMap((kind) => candidates.filter((candidate) => candidate.kind === kind));
}

export function narrowCandidates(candidates: readonly Candidate[], typed: string): Candidate[] {
  if (typed === "") return [...candidates];
  const wanted = typed.toLowerCase();
  return candidates.filter(
    (candidate) =>
      candidate.insertText.toLowerCase().startsWith(wanted) ||
      candidate.label.toLowerCase().startsWith(wanted),
  );
}

export function distinctCandidates(candidates: readonly Candidate[]): Candidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.kind}\u0000${candidate.insertText}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function commonPrefix(texts: readonly string[]): string {
  const [first, ...rest] = texts;
  if (first === undefined) return "";
  let length = first.length;
  for (const text of rest) {
    while (!text.startsWith(first.slice(0, length))) length--;
  }
  return first.slice(0, length);
}

function flagsWanted(choices: GroupingChoices): boolean {
  return choices.expanded.has("flag") || choices.typed.startsWith("-");
}

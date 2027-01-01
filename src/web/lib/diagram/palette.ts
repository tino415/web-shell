import type { Candidate } from "../kernel/contract";
import type { FunctionDescription } from "../lisp";

export interface PaletteGroup {
  category: string;
  entries: FunctionDescription[];
}

const UNCATEGORISED = "Other";
const OF_THE_FILE = "This file";

export function palette(descriptions: readonly FunctionDescription[], query = ""): PaletteGroup[] {
  const groups = new Map<string, FunctionDescription[]>();
  for (const description of descriptions.filter(isStep).filter(matching(query))) {
    const category = description.category ?? UNCATEGORISED;
    groups.set(category, [...(groups.get(category) ?? []), description]);
  }
  return [...groups.entries()]
    .map(([category, entries]) => ({ category, entries: entries.sort(commandsFirst) }))
    .sort(groupsWithCommandsFirst);
}

export function paletteCandidates(
  descriptions: readonly FunctionDescription[],
  query: string,
  ofTheFile: readonly FunctionDescription[] = [],
): Candidate[] {
  return palette(withThoseOfTheFile(descriptions, ofTheFile), query).flatMap((group) =>
    group.entries.map((entry) => ({
      value: entry.name,
      label: entry.label ?? entry.name,
      detail: [group.category, firstLine(entry.doc)].filter(Boolean).join(" · "),
    })),
  );
}

function withThoseOfTheFile(
  descriptions: readonly FunctionDescription[],
  ofTheFile: readonly FunctionDescription[],
): FunctionDescription[] {
  const byName = new Map(descriptions.map((each) => [each.name, each]));
  for (const own of ofTheFile) byName.set(own.name, { ...own, category: OF_THE_FILE });
  return [...byName.values()];
}

function isStep(description: FunctionDescription): boolean {
  return description.kind === "command" || description.kind === "function";
}

function matching(query: string): (description: FunctionDescription) => boolean {
  const needle = query.trim().toLowerCase();
  return (description) =>
    needle === "" ||
    [description.name, description.label ?? "", description.doc].some((field) =>
      field.toLowerCase().includes(needle),
    );
}

function commandsFirst(a: FunctionDescription, b: FunctionDescription): number {
  return rank(a) - rank(b) || a.name.localeCompare(b.name);
}

function rank(description: FunctionDescription): number {
  return description.kind === "command" ? 0 : 1;
}

function groupsWithCommandsFirst(a: PaletteGroup, b: PaletteGroup): number {
  const hasCommands = (group: PaletteGroup) =>
    group.entries.some((entry) => rank(entry) === 0) ? 0 : 1;
  return hasCommands(a) - hasCommands(b) || a.category.localeCompare(b.category);
}

function firstLine(text: string): string {
  return text.split("\n")[0] ?? "";
}

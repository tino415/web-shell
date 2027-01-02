import type { Candidate } from "../kernel/contract";
import type { FunctionDescription } from "../lisp";
import { nameAsWords, shownNameOf } from "../lisp/shown-name";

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

export type PlaceOfTheNew = "outside" | "inside" | "no step fits";

export interface ThingsToAdd {
  place: PlaceOfTheNew;
  described: readonly FunctionDescription[];
  ofTheFile?: readonly FunctionDescription[];
  firstSteps?: readonly string[];
}

export const NEW_COMMAND = {
  value: "defcommand",
  label: "New command",
  detail: "A command of your own, with a name and steps",
};

export const ONLY_WHEN = {
  value: "when",
  label: "Only when…",
  detail: "when · Steps that run only when a condition holds",
};

export const EITHER_OR = {
  value: "if",
  label: "Either… or…",
  detail: "if · Steps for when it holds, and steps for when not",
};

export function paletteCandidates(things: ThingsToAdd, query: string): Candidate[] {
  const { place, firstSteps = [] } = things;
  const rows = (each: Candidate[]) => each.filter(rowMatching(query));
  if (place === "no step fits") return rows([NEW_COMMAND]);
  const functions = functionCandidates(things, query);
  if (place === "outside") return [...rows([NEW_COMMAND]), ...functions];
  const first = firstSteps.flatMap((name) => functions.find(({ value }) => value === name) ?? []);
  const others = functions.filter((each) => !first.includes(each));
  return [...first, ...rows([ONLY_WHEN, EITHER_OR, NEW_COMMAND]), ...others];
}

function functionCandidates(
  { described, ofTheFile = [] }: ThingsToAdd,
  query: string,
): Candidate[] {
  return palette(withThoseOfTheFile(described, ofTheFile), query).flatMap((group) =>
    group.entries.map((entry) => ({
      value: entry.name,
      label: shownNameOf(entry),
      detail: [group.category, firstLine(entry.doc)].filter(Boolean).join(" · "),
    })),
  );
}

function rowMatching(query: string): (row: Candidate) => boolean {
  const needle = withoutEllipses(query.trim());
  return ({ value, label = value }) =>
    [value, label].some((field) => withoutEllipses(field).includes(needle));
}

function withoutEllipses(words: string): string {
  return words.toLowerCase().replaceAll("…", "").replaceAll("...", "");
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
    [description.name, nameAsWords(description.name), description.doc].some((field) =>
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

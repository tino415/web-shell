import { listToArray, LispSymbol, type LispValue } from "../lisp/values";
import type { TouchButton, TouchRowEntry } from "./contract";
import { lookupKey, whereIs, type Keymap } from "./keymap";
import { formatKeySequence, parseKeySequence } from "./keys";

export interface TouchRowSources {
  modeEntries: readonly TouchRowEntry[];
  variableEntries: readonly TouchRowEntry[];
  keymaps: Keymap[];
  globalMap: Keymap;
  labelOfCommand(name: string): string;
}

export function touchButtons(sources: TouchRowSources): TouchButton[] {
  const seen = new Set<string>();
  const buttons: TouchButton[] = [];
  const sharedEntries = sources.variableEntries.map((entry) => entryOfTheBuffer(entry, sources));
  for (const entry of [...sources.modeEntries, ...sharedEntries]) {
    const identity = "command" in entry ? `command ${entry.command}` : `key ${entry.key}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    buttons.push(buttonOf(entry, sources));
  }
  return buttons;
}

export function touchRowEntriesOf(value: LispValue): TouchRowEntry[] {
  return listToArray(value).flatMap((item): TouchRowEntry[] => {
    if (item instanceof LispSymbol) return [{ command: item.name }];
    if (typeof item !== "string") return [];
    try {
      const [key] = parseKeySequence(item);
      return key === undefined ? [] : [{ key }];
    } catch {
      return [];
    }
  });
}

function entryOfTheBuffer(
  entry: TouchRowEntry,
  { keymaps, globalMap }: TouchRowSources,
): TouchRowEntry {
  if ("key" in entry) return entry;
  const globalKeys = whereIs([globalMap], entry.command)[0];
  const inTheBuffer = globalKeys && lookupKey(keymaps, globalKeys);
  return inTheBuffer?.kind === "command" ? { command: inTheBuffer.command } : entry;
}

function buttonOf(entry: TouchRowEntry, sources: TouchRowSources): TouchButton {
  if ("key" in entry) return { label: entry.key, keys: "", entry };
  const keys = whereIs(sources.keymaps, entry.command)[0];
  return {
    label: sources.labelOfCommand(entry.command),
    keys: keys === undefined ? "" : formatKeySequence(keys),
    entry,
  };
}

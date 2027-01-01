import type { TextPatch } from "../text/contract";

export function lastToFirst(patches: readonly TextPatch[]): TextPatch[] {
  return [...patches].sort((a, b) => b.from - a.from);
}

export function applyPatches(text: string, patches: readonly TextPatch[]): string {
  return lastToFirst(patches).reduce(
    (result, patch) => result.slice(0, patch.from) + patch.insert + result.slice(patch.to),
    text,
  );
}

export function insertion(at: number, insert: string): TextPatch {
  return { from: at, to: at, insert };
}

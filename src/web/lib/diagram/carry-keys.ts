import type { TextPatch } from "../text/contract";

export type SpanFlags = Readonly<Record<string, boolean>>;

export function carryKeys(
  flags: SpanFlags,
  patches: readonly TextPatch[],
): Record<string, boolean> {
  return Object.fromEntries(
    Object.entries(flags).flatMap(([key, flag]) => {
      const carried = carryKey(key, patches);
      return carried === undefined ? [] : [[carried, flag]];
    }),
  );
}

export function carryKey(key: string, patches: readonly TextPatch[]): string | undefined {
  const parsed = /^(\d+)-(\d+)(.*)$/.exec(key);
  if (!parsed) return undefined;
  const [, startText, endText, rest] = parsed;
  const start = Number(startText);
  const end = Number(endText);
  let startShift = 0;
  let endShift = 0;
  for (const patch of patches) {
    const growth = patch.insert.length - (patch.to - patch.from);
    switch (placeOf(patch, start, end)) {
      case "before":
        startShift += growth;
        endShift += growth;
        break;
      case "inside":
        endShift += growth;
        break;
      case "overlapping":
        return undefined;
    }
  }
  return `${start + startShift}-${end + endShift}${rest}`;
}

function placeOf(
  patch: TextPatch,
  start: number,
  end: number,
): "before" | "after" | "inside" | "overlapping" {
  if (patch.to <= start) return "before";
  if (patch.from >= end) return "after";
  if (start <= patch.from && patch.to <= end) return "inside";
  return "overlapping";
}

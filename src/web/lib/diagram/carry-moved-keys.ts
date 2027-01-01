import type { Span } from "../lisp";
import type { SpanFlags } from "./carry-keys";

export function carryMovedKeys(
  flags: SpanFlags,
  first: Span,
  second: Span,
): Record<string, boolean> {
  return Object.fromEntries(
    Object.entries(flags).map(([key, flag]) => [movedKey(key, first, second), flag]),
  );
}

function movedKey(key: string, first: Span, second: Span): string {
  const [, start, end, rest] = /^(\d+)-(\d+)(.*)$/.exec(key)!;
  const span = { start: Number(start), end: Number(end) };
  const shift = shiftOf(span, first, second);
  return `${span.start + shift}-${span.end + shift}${rest}`;
}

function shiftOf(span: Span, first: Span, second: Span): number {
  if (isWithin(span, first)) return second.end - first.end;
  if (isWithin(span, second)) return first.start - second.start;
  const between = { start: first.end, end: second.start };
  return isWithin(span, between) ? lengthOf(second) - lengthOf(first) : 0;
}

function isWithin(inner: Span, outer: Span): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

function lengthOf({ start, end }: Span): number {
  return end - start;
}

export interface PickedWord {
  text: string;
  start: number;
  end: number;
  parts: string[];
}

interface Span {
  start: number;
  end: number;
}

const closerOf = new Map([
  ['"', '"'],
  ["'", "'"],
  ["`", "`"],
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
  ["<", ">"],
]);
const openerOf = new Map([...closerOf].map(([opener, closer]) => [closer, opener]));
const wrappers = new Set([...closerOf.keys(), ...openerOf.keys()]);
const trailingPunctuation = new Set([",", ";", ":", "!", "?"]);
const mostParts = 4;

export function pickWordAt(line: string, offset: number): PickedWord | undefined {
  const token = tokenAt(line, offset) ?? tokenAt(line, offset - 1);
  if (token === undefined) return undefined;
  const { start, end } = withoutWrapping(line, token);
  const text = line.slice(start, end);
  return { text, start, end, parts: partsOf(text) };
}

function tokenAt(line: string, offset: number): Span | undefined {
  if (offset < 0 || offset >= line.length || isBlank(line.charAt(offset))) return undefined;
  let start = offset;
  while (start > 0 && !isBlank(line.charAt(start - 1))) start--;
  let end = offset + 1;
  while (end < line.length && !isBlank(line.charAt(end))) end++;
  return { start, end };
}

function isBlank(character: string): boolean {
  return /\s/.test(character);
}

function withoutWrapping(line: string, token: Span): Span {
  const partnerOf = partnersIn(line, token);
  let { start, end } = token;
  while (start < end) {
    const first = line.charAt(start);
    const last = line.charAt(end - 1);
    if (start < end - 1 && partnerOf.get(start) === end - 1) {
      start++;
      end--;
    } else if (wrappers.has(first) && !partnerOf.has(start)) start++;
    else if (wrappers.has(last) && !partnerOf.has(end - 1)) end--;
    else if (trailingPunctuation.has(last)) end--;
    else {
      const beforeDots = endBeforeDots(line, start, end);
      if (beforeDots === end) break;
      end = beforeDots;
    }
  }
  return /[\p{L}\p{N}]/u.test(line.slice(start, end)) ? { start, end } : token;
}

function partnersIn(line: string, token: Span): Map<number, number> {
  const partnerOf = new Map<number, number>();
  const openedAt = new Map([...closerOf.keys()].map((opener) => [opener, [] as number[]]));
  for (let at = token.start; at < token.end; at++) {
    const character = line.charAt(at);
    const opened = openedAt.get(openerOf.get(character) ?? "")?.pop();
    if (opened !== undefined) {
      partnerOf.set(opened, at);
      partnerOf.set(at, opened);
    } else openedAt.get(character)?.push(at);
  }
  return partnerOf;
}

function endBeforeDots(line: string, start: number, end: number): number {
  let beforeDots = end;
  while (beforeDots > start && line.charAt(beforeDots - 1) === ".") beforeDots--;
  const dotsAreAPathSegment = beforeDots > start && line.charAt(beforeDots - 1) === "/";
  return dotsAreAPathSegment ? end : beforeDots;
}

function partsOf(text: string): string[] {
  const addressStart = text.search(/https?:\/\//);
  if (addressStart > 0) return partsAroundAddress(text, addressStart);
  if (text.includes("://")) return [];
  const pieces = text.split(/[:=]/).filter((piece) => piece !== "");
  return pieces.length >= 2 && pieces.length <= mostParts ? pieces.map(unwrapped) : [];
}

function partsAroundAddress(text: string, addressStart: number): string[] {
  const label = text.slice(0, addressStart).replace(/[:=]["'`(<[{]?$/, "");
  const parts = [label, text.slice(addressStart)].map(unwrapped);
  return parts.filter((part) => /[\p{L}\p{N}]/u.test(part));
}

function unwrapped(piece: string): string {
  const { start, end } = withoutWrapping(piece, { start: 0, end: piece.length });
  return piece.slice(start, end);
}

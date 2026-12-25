import type { OutputLine, RenderedOutput } from "./rendered-output";

export interface FoundText {
  line: number;
  start: number;
  end: number;
}

export interface Piece {
  text: string;
  style: string;
  found: boolean;
}

export interface FoundLine {
  first: FoundText;
  pieces: Piece[];
}

export interface Found {
  lines: FoundLine[];
  total: number;
}

export interface Searchable {
  lines: OutputLine[];
  texts: string[];
}

interface Span {
  start: number;
  end: number;
}

const excerptLength = 120;
const leadIn = 30;
const cut: Piece = { text: "…", style: "", found: false };

export function searchable(output: RenderedOutput): Searchable {
  return { lines: output.lines, texts: output.text.split("\n") };
}

export function findInOutput(output: Searchable, query: string, drawnAtMost: number): Found {
  const found: Found = { lines: [], total: 0 };
  if (query === "") return found;
  const anywhere = new RegExp(literally(query), "iu");
  output.texts.forEach((text, index) => {
    const line = output.lines[index];
    const match = anywhere.exec(text);
    if (line === undefined || match === null) return;
    found.total += 1;
    if (found.lines.length === drawnAtMost) return;
    const first = { line: index, start: match.index, end: match.index + match[0].length };
    found.lines.push({ first, pieces: excerptOf(line, text, first, query) });
  });
  return found;
}

function excerptOf(line: OutputLine, text: string, first: FoundText, query: string): Piece[] {
  const wantedStart = Math.max(0, Math.min(first.start - leadIn, text.length - excerptLength));
  const start = isInsideCharacter(text, wantedStart) ? wantedStart - 1 : wantedStart;
  const wantedEnd = Math.min(text.length, Math.max(start + excerptLength, first.end));
  const end = isInsideCharacter(text, wantedEnd) ? wantedEnd + 1 : wantedEnd;
  const hits = spansOf(text.slice(start, end), query).map((hit) => ({
    start: start + hit.start,
    end: start + hit.end,
  }));
  return [
    ...(start > 0 ? [cut] : []),
    ...piecesOf(line, { start, end }, hits),
    ...(end < text.length ? [cut] : []),
  ];
}

function isInsideCharacter(text: string, at: number): boolean {
  return at > 0 && at < text.length && text.codePointAt(at - 1)! > 0xffff;
}

function spansOf(text: string, query: string): Span[] {
  const every = new RegExp(literally(query), "giu");
  const spans: Span[] = [];
  for (let match = every.exec(text); match !== null; match = every.exec(text)) {
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  return spans;
}

function piecesOf(line: OutputLine, shown: Span, hits: Span[]): Piece[] {
  const pieces: Piece[] = [];
  let runStart = 0;
  let next = 0;
  for (const run of line) {
    if (runStart >= shown.end) break;
    const runEnd = runStart + run.text.length;
    const stop = Math.min(runEnd, shown.end);
    let at = Math.max(runStart, shown.start);
    while (at < stop) {
      while (isBehind(hits[next], at)) next += 1;
      const hit = hits[next];
      const found = hit !== undefined && hit.start <= at;
      const until = Math.min(stop, found ? hit.end : (hit?.start ?? stop));
      const text = run.text.slice(at - runStart, until - runStart);
      addTo(pieces, { text, style: run.style, found });
      at = until;
    }
    runStart = runEnd;
  }
  return pieces;
}

function addTo(pieces: Piece[], piece: Piece) {
  const last = pieces.at(-1);
  if (last !== undefined && last.found === piece.found && last.style === piece.style) {
    last.text += piece.text;
  } else {
    pieces.push(piece);
  }
}

function isBehind(hit: Span | undefined, at: number): boolean {
  return hit !== undefined && hit.end <= at;
}

function literally(query: string): string {
  return query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

import type { IBuffer, IBufferCell, IBufferLine } from "@xterm/xterm";

export interface OutputRun {
  text: string;
  style: string;
}

export type OutputLine = OutputRun[];

export interface RenderedOutput {
  lines: OutputLine[];
  text: string;
  cols: number;
  linesDropped: boolean;
}

export function renderBuffer(buffer: IBuffer, cols: number, linesDropped: boolean): RenderedOutput {
  const cell = buffer.getNullCell();
  const lines: OutputLine[] = [];
  for (let y = 0; y < buffer.length; y++) {
    const row = buffer.getLine(y);
    if (!row) continue;
    const below = buffer.getLine(y + 1);
    const end = below?.isWrapped ? wrapEnd(row, below, cols, cell) : contentEnd(row, cols, cell);
    const runs = runsOf(row, end, cell);
    const previous = lines.at(-1);
    if (row.isWrapped && previous) appendRuns(previous, runs);
    else lines.push(runs);
  }
  while (lines.length > 0 && isBlank(lines.at(-1)!)) lines.pop();
  return {
    lines,
    text: lines.map((line) => line.map((run) => run.text).join("")).join("\n"),
    cols,
    linesDropped,
  };
}

export function plainOutput(text: string, cols: number): RenderedOutput {
  const lines = text.split("\n").map((line) => [{ text: line, style: "" }]);
  return { lines, text, cols, linesDropped: false };
}

function wrapEnd(row: IBufferLine, below: IBufferLine, cols: number, cell: IBufferCell): number {
  if (below.getCell(0, cell)?.getWidth() !== 2) return cols;
  const styleBelow = styleOf(cell);
  const lastIsEmpty = row.getCell(cols - 1, cell)?.getChars() === "" && cell.getWidth() === 1;
  return lastIsEmpty && styleOf(cell) === styleBelow ? cols - 1 : cols;
}

function contentEnd(row: IBufferLine, cols: number, cell: IBufferCell): number {
  for (let x = Math.min(cols, row.length) - 1; x >= 0; x--) {
    row.getCell(x, cell);
    const chars = cell.getChars();
    if ((chars !== "" && chars !== " ") || !cell.isBgDefault() || cell.isInverse()) return x + 1;
  }
  return 0;
}

function runsOf(row: IBufferLine, end: number, cell: IBufferCell): OutputLine {
  const runs: OutputLine = [];
  let text = "";
  let style = "";
  for (let x = 0; x < end; x++) {
    row.getCell(x, cell);
    if (cell.getWidth() === 0) continue;
    const cellStyle = styleOf(cell);
    if (cellStyle !== style && text !== "") {
      runs.push({ text, style });
      text = "";
    }
    style = cellStyle;
    text += cell.getChars() || " ";
  }
  if (text !== "") runs.push({ text, style });
  return runs;
}

function appendRuns(line: OutputLine, runs: OutputLine): void {
  const last = line.at(-1);
  const [first, ...rest] = runs;
  if (last && first && last.style === first.style) {
    last.text += first.text;
    line.push(...rest);
  } else {
    line.push(...runs);
  }
}

function isBlank(line: OutputLine): boolean {
  return line.every((run) => run.style === "" && run.text.trim() === "");
}

const styleCache = new Map<string, string>();

function styleOf(cell: IBufferCell): string {
  const key = [
    cell.getFgColorMode(),
    cell.getFgColor(),
    cell.getBgColorMode(),
    cell.getBgColor(),
    cell.isBold(),
    cell.isDim(),
    cell.isItalic(),
    cell.isUnderline(),
    cell.isStrikethrough(),
    cell.isOverline(),
    cell.isInverse(),
    cell.isInvisible(),
  ].join(",");
  let style = styleCache.get(key);
  if (style === undefined) {
    style = computeStyle(cell);
    styleCache.set(key, style);
  }
  return style;
}

function computeStyle(cell: IBufferCell): string {
  const bold = cell.isBold() !== 0;
  let foreground = colorOf(cell.isFgDefault(), cell.isFgRGB(), cell.getFgColor(), bold);
  let background = colorOf(cell.isBgDefault(), cell.isBgRGB(), cell.getBgColor(), false);
  if (cell.isInverse()) {
    [foreground, background] = [
      background ?? "var(--terminal-bg)",
      foreground ?? "var(--terminal-fg)",
    ];
  }
  if (cell.isInvisible()) foreground = "transparent";
  const declarations: string[] = [];
  if (foreground) declarations.push(`color:${foreground}`);
  if (background) declarations.push(`background:${background}`);
  if (bold) declarations.push("font-weight:bold");
  if (cell.isItalic()) declarations.push("font-style:italic");
  if (cell.isDim()) declarations.push("opacity:0.6");
  const lines = [
    cell.isUnderline() ? "underline" : "",
    cell.isStrikethrough() ? "line-through" : "",
    cell.isOverline() ? "overline" : "",
  ].filter(Boolean);
  if (lines.length > 0) declarations.push(`text-decoration:${lines.join(" ")}`);
  return declarations.join(";");
}

function colorOf(
  isDefault: boolean,
  isRgb: boolean,
  value: number,
  brightenBold: boolean,
): string | undefined {
  if (isDefault) return undefined;
  if (isRgb) return hex((value >> 16) & 255, (value >> 8) & 255, value & 255);
  if (value < 16) return `var(--ansi-${brightenBold && value < 8 ? value + 8 : value})`;
  return paletteColor(value);
}

const cubeLevels = [0, 95, 135, 175, 215, 255] as const;

function paletteColor(index: number): string {
  if (index >= 232) {
    const gray = 8 + (index - 232) * 10;
    return hex(gray, gray, gray);
  }
  const cube = index - 16;
  return hex(
    cubeLevels[Math.floor(cube / 36) % 6]!,
    cubeLevels[Math.floor(cube / 6) % 6]!,
    cubeLevels[cube % 6]!,
  );
}

function hex(red: number, green: number, blue: number): string {
  return "#" + [red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("");
}

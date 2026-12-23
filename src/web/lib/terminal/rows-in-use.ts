import type { IBuffer } from "@xterm/xterm";

export function rowsInUse(buffer: IBuffer, rows: number): number {
  if (buffer.type === "alternate" || buffer.baseY > 0) return rows;
  for (let row = rows - 1; row > 0; row--) {
    if (buffer.getLine(row)?.translateToString(true).trim()) return row + 1;
  }
  return 1;
}

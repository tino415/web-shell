import type { TerminalSize } from "../../../shared/protocol";

export interface ListArea {
  width: number;
  height: number;
  cellWidth: number;
  cellHeight: number;
}

const blockHeaderAllowance = 72;
const minimum: TerminalSize = { cols: 20, rows: 5 };

export function terminalSizeFor(area: ListArea): TerminalSize {
  if (area.cellWidth <= 0 || area.cellHeight <= 0) return { cols: 80, rows: 24 };
  return {
    cols: Math.max(minimum.cols, Math.floor(area.width / area.cellWidth)),
    rows: Math.max(
      minimum.rows,
      Math.floor((area.height - blockHeaderAllowance) / Math.ceil(area.cellHeight)),
    ),
  };
}

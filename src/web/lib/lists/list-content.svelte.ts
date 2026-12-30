import type { CalledFrom } from "./called-from";

export interface ListRow {
  title: string;
  detail?: string;
  keys?: string;
  run?: () => unknown;
}

export type RowSource = () => readonly ListRow[] | Promise<readonly ListRow[]>;

export interface ListSpec {
  title: string;
  rows: RowSource;
  cursorAtEnd?: boolean;
  from?: CalledFrom;
}

export class ListContent {
  title = $state("");
  rows = $state.raw<readonly ListRow[]>([]);
  cursor = $state(0);
  filter = $state("");
  from: CalledFrom | undefined;
  private source: RowSource = () => [];
  private cursorAtEnd = false;

  readonly visibleRows = $derived(this.rows.filter((row) => rowMatches(row, this.filter)));

  get rowAtCursor(): ListRow | undefined {
    return this.visibleRows[this.cursor];
  }

  async replace(spec: ListSpec): Promise<void> {
    this.title = spec.title;
    this.source = spec.rows;
    this.from = spec.from;
    this.cursorAtEnd = spec.cursorAtEnd ?? false;
    this.filter = "";
    this.cursor = 0;
    await this.refresh();
    if (this.cursorAtEnd) this.cursor = Math.max(0, this.visibleRows.length - 1);
  }

  async refresh(): Promise<void> {
    this.rows = await this.source();
    this.cursor = clamp(this.cursor, this.visibleRows.length);
  }

  moveCursor(delta: number): void {
    this.cursor = clamp(this.cursor + delta, this.visibleRows.length);
  }

  setCursor(index: number): void {
    this.cursor = clamp(index, this.visibleRows.length);
  }

  setFilter(text: string): void {
    this.filter = text;
    this.cursor = 0;
  }
}

function rowMatches(row: ListRow, filter: string): boolean {
  const needle = filter.trim().toLowerCase();
  if (needle === "") return true;
  return [row.title, row.detail, row.keys].some((text) => text?.toLowerCase().includes(needle));
}

function clamp(index: number, length: number): number {
  return Math.min(Math.max(index, 0), Math.max(length - 1, 0));
}

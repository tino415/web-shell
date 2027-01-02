import type { CalledFrom } from "./called-from";

export type FieldKind = "text" | "number" | "state";

export type FieldValue = string | number;

export type Tone = "ok" | "warn";

export interface ListField {
  name: string;
  label: string;
  kind?: FieldKind;
  tones?: Readonly<Record<string, Tone>>;
}

export interface ListRow {
  id?: string;
  title: string;
  detail?: string;
  keys?: string;
  fields?: Readonly<Record<string, FieldValue | undefined>>;
  run?: () => unknown;
}

export interface ListAction {
  label: string;
  losesWork?: boolean;
  needsOneRow?: boolean;
  run: (marked: readonly ListRow[]) => unknown;
}

export interface ListOrder {
  label: string;
  field?: string;
  valueIn?: (row: ListRow) => FieldValue | undefined;
}

export type RowSource = () => readonly ListRow[] | Promise<readonly ListRow[]>;

export interface ListSpec {
  title: string;
  rows: RowSource;
  fields?: readonly ListField[];
  givenOrder?: string;
  sortedBy?: string;
  actions?: readonly ListAction[];
  cursorAtEnd?: boolean;
  from?: CalledFrom;
}

const asListed: ListOrder = { label: "As listed" };

export class ListContent {
  title = $state("");
  rows = $state.raw<readonly ListRow[]>([]);
  fields = $state.raw<readonly ListField[]>([]);
  actions = $state.raw<readonly ListAction[]>([]);
  orders = $state.raw<readonly ListOrder[]>([asListed]);
  sortedBy = $state.raw<ListOrder>(asListed);
  isTurnedRound = $state(false);
  cursor = $state(0);
  filter = $state("");
  filterIsAskedFor = $state(false);
  filterHasTheKeys = $state(false);
  from: CalledFrom | undefined;
  isFilled = false;
  private markedIds = $state.raw<ReadonlySet<string>>(new Set());
  private source: RowSource = () => [];
  private cursorAtEnd = false;
  private latestRefresh = 0;

  readonly visibleRows = $derived(
    inOrder(
      this.rows.filter((row) => rowMatches(row, this.filter)),
      this.sortedBy,
      this.isTurnedRound,
    ),
  );

  readonly markedRows = $derived(this.rows.filter((row) => this.isMarked(row)));

  readonly hiddenMarks = $derived(
    this.markedRows.length - this.visibleRows.filter((row) => this.isMarked(row)).length,
  );

  readonly everyVisibleRowIsMarked = $derived(
    this.visibleRows.length > 0 && this.visibleRows.every((row) => this.isMarked(row)),
  );

  get rowAtCursor(): ListRow | undefined {
    return this.visibleRows[this.cursor];
  }

  get takesMarks(): boolean {
    return this.actions.length > 0;
  }

  async replace(spec: ListSpec): Promise<void> {
    const rows = await spec.rows();
    this.latestRefresh += 1;
    this.isFilled = true;
    this.title = spec.title;
    this.source = spec.rows;
    this.from = spec.from;
    this.fields = spec.fields ?? [];
    this.actions = spec.actions ?? [];
    this.orders = ordersOf(spec);
    this.sortedBy = this.orders.find(({ field }) => field === spec.sortedBy) ?? this.orders[0]!;
    this.isTurnedRound = false;
    this.cursorAtEnd = spec.cursorAtEnd ?? false;
    this.filter = "";
    this.filterIsAskedFor = false;
    this.filterHasTheKeys = false;
    this.cursor = 0;
    this.unmarkAll();
    this.rows = rows;
    if (this.cursorAtEnd) this.cursor = Math.max(0, this.visibleRows.length - 1);
  }

  async refresh(): Promise<void> {
    this.latestRefresh += 1;
    const refresh = this.latestRefresh;
    const rows = await this.source();
    if (refresh !== this.latestRefresh) return;
    this.rows = rows;
    this.cursor = clamp(this.cursor, this.visibleRows.length);
    this.markedIds = new Set(this.markedRows.map(idOf));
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

  askForTheFilter(): void {
    this.filterIsAskedFor = true;
    this.filterHasTheKeys = true;
  }

  sortBy(order: ListOrder): void {
    this.isTurnedRound = order === this.sortedBy && !this.isTurnedRound;
    this.sortedBy = order;
    this.cursor = 0;
  }

  isMarked(row: ListRow): boolean {
    return this.markedIds.has(idOf(row));
  }

  mark(...rows: readonly ListRow[]): void {
    if (this.takesMarks) this.markedIds = new Set([...this.markedIds, ...rows.map(idOf)]);
  }

  unmark(...rows: readonly ListRow[]): void {
    const ids = new Set(rows.map(idOf));
    this.markedIds = new Set([...this.markedIds].filter((id) => !ids.has(id)));
  }

  toggleMark(row: ListRow): void {
    if (this.isMarked(row)) this.unmark(row);
    else this.mark(row);
  }

  markEveryVisibleRow(): void {
    this.mark(...this.visibleRows);
  }

  unmarkAll(): void {
    this.markedIds = new Set();
  }

  async runOnMarked(action: ListAction): Promise<void> {
    try {
      await action.run(this.markedRows);
    } catch (error) {
      await this.refresh().catch(() => undefined);
      throw error;
    }
    await this.refresh();
  }
}

export function ordersOf({
  givenOrder,
  fields = [],
}: Pick<ListSpec, "givenOrder" | "fields">): ListOrder[] {
  return [
    givenOrder === undefined ? asListed : { label: givenOrder },
    { label: "Name", valueIn: (row) => row.title },
    ...fields.map(({ name, label, kind }): ListOrder => ({
      label,
      field: name,
      valueIn: ({ fields }) =>
        kind === "number" ? numberIfItReadsAsOne(fields?.[name]) : fields?.[name],
    })),
  ];
}

function numberIfItReadsAsOne(value: FieldValue | undefined): FieldValue | undefined {
  if (typeof value !== "string" || value.trim() === "") return value;
  const number = Number(value);
  return Number.isNaN(number) ? value : number;
}

function inOrder(
  rows: readonly ListRow[],
  { valueIn }: ListOrder,
  isTurnedRound: boolean,
): readonly ListRow[] {
  if (valueIn === undefined) return isTurnedRound ? rows.toReversed() : rows;
  const hasValue = (row: ListRow) => (valueIn(row) ?? "") !== "";
  const direction = isTurnedRound ? -1 : 1;
  return [
    ...rows
      .filter(hasValue)
      .sort((left, right) => direction * compareValues(valueIn(left)!, valueIn(right)!)),
    ...rows.filter((row) => !hasValue(row)),
  ];
}

const collator = new Intl.Collator(undefined, { numeric: true });

function compareValues(left: FieldValue, right: FieldValue): number {
  if (typeof left === "number" && typeof right === "number") return left - right;
  return collator.compare(String(left), String(right));
}

function rowMatches(row: ListRow, filter: string): boolean {
  const needle = filter.trim().toLowerCase();
  if (needle === "") return true;
  return [row.title, row.detail, row.keys, ...Object.values(row.fields ?? {})].some((value) =>
    String(value ?? "")
      .toLowerCase()
      .includes(needle),
  );
}

function idOf(row: ListRow): string {
  return row.id ?? row.title;
}

function clamp(index: number, length: number): number {
  return Math.min(Math.max(index, 0), Math.max(length - 1, 0));
}

<script lang="ts">
  import { keepFocus } from "../screen/keep-focus";
  import type { FieldValue, ListContent, ListOrder, ListRow } from "./list-content.svelte";

  interface Props {
    list: ListContent;
    onRun(row: ListRow): void;
  }

  let { list, onRun }: Props = $props();

  let rowsElement: HTMLElement;

  const hasFields = $derived(list.fields.length > 0);
  const stateFields = $derived(list.fields.filter(({ kind }) => kind === "state"));
  const wordFields = $derived(list.fields.filter(({ kind }) => kind !== "state"));
  const columns = $derived(
    [
      list.takesMarks && "[box] auto",
      "[title] minmax(0, 1fr)",
      ...list.fields.map((_, index) => `[field-${index}] fit-content(${60 / list.fields.length}%)`),
      "[keys] auto",
    ]
      .filter(Boolean)
      .join(" "),
  );

  const barIsShown = $derived(list.markedRows.length > 0);

  $effect(() => {
    void [list.sortedBy, list.isTurnedRound, barIsShown];
    const row = rowsElement.querySelectorAll<HTMLElement>(".row")[list.cursor];
    row?.scrollIntoView?.({ block: "nearest" });
  });

  export function focus(): void {
    rowsElement.focus({ preventScroll: true });
  }

  function tap(index: number) {
    const row = list.visibleRows[index];
    list.setCursor(index);
    if (row) onRun(row);
  }

  function tapBox(event: MouseEvent, index: number) {
    event.stopPropagation();
    const row = list.visibleRows[index];
    list.setCursor(index);
    if (row) list.toggleMark(row);
  }

  function tapBoxOfTheHead() {
    if (list.everyVisibleRowIsMarked) list.unmark(...list.visibleRows);
    else list.markEveryVisibleRow();
  }

  function arrowOf(order: ListOrder): string {
    if (order !== list.sortedBy) return "";
    return list.isTurnedRound ? " ↓" : " ↑";
  }

  function columnOf(field: (typeof list.fields)[number]): string {
    return `grid-column: field-${list.fields.indexOf(field)}`;
  }

  function isShown(value: FieldValue | undefined): value is FieldValue {
    return value !== undefined && value !== "";
  }
</script>

<div class={["table", { fielded: hasFields }]} style:--columns={columns}>
  {#if hasFields}
    <div class="head" role="group" aria-label="Columns" data-buttons-take-enter>
      {#if list.takesMarks}
        {@render box("Mark every row", list.everyVisibleRowIsMarked, tapBoxOfTheHead)}
      {/if}
      {#each list.orders.slice(1) as order, index (order)}
        <button
          type="button"
          class={[
            "column",
            {
              sorted: order === list.sortedBy,
              number: list.fields[index - 1]?.kind === "number",
            },
          ]}
          style:grid-column={index === 0 ? "title" : `field-${index - 1}`}
          onpointerdown={keepFocus}
          onclick={() => list.sortBy(order)}
        >
          {order.label}{arrowOf(order)}
        </button>
      {/each}
    </div>
  {/if}
  <ul class="rows" bind:this={rowsElement} tabindex="-1" role="listbox" aria-label={list.title}>
    {#each list.visibleRows as row, index (index)}
      {const isMarked = $derived(list.isMarked(row))}
      <li
        class={["row", { runnable: row.run !== undefined, marked: isMarked }]}
        role="option"
        aria-selected={index === list.cursor}
        aria-checked={list.takesMarks ? isMarked : undefined}
        onclick={() => tap(index)}
        onkeydown={() => undefined}
      >
        <span class="text">
          <span class="name">
            <span class="row-title">{row.title}</span>
            {#if row.detail}
              <span class="detail">{row.detail}</span>
            {/if}
          </span>
          {#if hasFields}
            <span class="words">
              {#each wordFields as field (field)}
                {const value = $derived(row.fields?.[field.name])}
                {#if isShown(value)}
                  <span
                    class={["word", { number: field.kind === "number" }]}
                    style={columnOf(field)}
                  >
                    {value}
                  </span>
                {/if}
              {/each}
            </span>
          {/if}
        </span>
        {#each stateFields as field (field)}
          {const value = $derived(row.fields?.[field.name])}
          {#if isShown(value)}
            <span class={["state", field.tones?.[value]]} style={columnOf(field)}>{value}</span>
          {/if}
        {/each}
        {#if row.keys}
          <span class="keys">{row.keys}</span>
        {/if}
        {#if list.takesMarks}
          {@render box(`Mark ${row.title}`, isMarked, (event) => tapBox(event, index))}
        {/if}
      </li>
    {/each}
  </ul>
</div>

{#snippet box(label: string, isChecked: boolean, onTap: (event: MouseEvent) => void)}
  <button
    type="button"
    class="box"
    role="checkbox"
    aria-checked={isChecked}
    aria-label={label}
    data-buttons-take-enter
    onpointerdown={keepFocus}
    onclick={onTap}
  >
    <span class="square">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M5 12.5 10 17.5 19 7"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  </button>
{/snippet}

<style>
  .table {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-block-size: 0;
  }

  .head {
    display: none;
  }

  .rows {
    flex: 1 1 auto;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
    outline: none;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-block-size: var(--size-tap);
    padding: var(--space-1) var(--space-3);
    border-block-end: 1px solid var(--color-border);
  }

  .runnable {
    cursor: pointer;
  }

  .row[aria-selected="true"] {
    background: var(--color-raised);
    box-shadow: inset 3px 0 0 var(--color-accent);
  }

  .row.marked {
    background: color-mix(in srgb, var(--color-accent) 12%, var(--color-bg));
  }

  .text,
  .name {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
  }

  .text {
    flex: 1 1 auto;
  }

  .row-title {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .detail,
  .words {
    color: var(--color-muted);
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }

  .word:not(:first-child)::before {
    content: "\a0· ";
  }

  .state {
    flex: none;
    padding: 2px var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-surface);
    color: var(--color-muted);
    font-size: 0.75rem;
    white-space: nowrap;
  }

  .state.ok {
    border-color: color-mix(in srgb, var(--color-ok) 40%, transparent);
    background: color-mix(in srgb, var(--color-ok) 10%, var(--color-surface));
    color: var(--color-ok);
  }

  .state.warn {
    border-color: color-mix(in srgb, var(--color-warn) 40%, transparent);
    background: color-mix(in srgb, var(--color-warn) 10%, var(--color-surface));
    color: var(--color-warn);
  }

  .keys {
    flex: 0 0 auto;
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }

  .box {
    display: grid;
    flex: none;
    align-self: stretch;
    place-items: center;
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    margin-block: calc(-1 * var(--space-1));
    margin-inline-end: calc(-1 * var(--space-2));
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }

  .box:focus-visible {
    outline-offset: -2px;
  }

  .square {
    display: grid;
    place-items: center;
    inline-size: 24px;
    block-size: 24px;
    border: 2px solid var(--color-muted);
    border-radius: 6px;
    background: var(--color-surface);
    color: transparent;
  }

  .box[aria-checked="true"] .square {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
  }

  @media (width < 720px) {
    .rows {
      display: flex;
      flex-direction: column;
    }

    .row {
      flex: none;
    }

    .row:first-child {
      margin-block-start: auto;
    }
  }

  @media (width >= 720px) {
    .box {
      order: -1;
      margin-inline: calc(-1 * var(--space-2)) 0;
    }

    .fielded {
      display: grid;
      grid-template: auto minmax(0, 1fr) / var(--columns);
      column-gap: var(--space-4);
    }

    .fielded > .head,
    .fielded > .rows,
    .fielded .row {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      align-items: center;
    }

    .fielded > .rows {
      grid-auto-rows: auto;
      align-content: start;
    }

    .head {
      padding-inline: var(--space-3);
      border-block: 1px solid var(--color-border);
      background: var(--color-surface);
    }

    .column {
      min-block-size: var(--size-tap);
      padding: 0;
      border: 0;
      background: none;
      color: var(--color-muted);
      font: inherit;
      font-size: 0.75rem;
      font-weight: 600;
      text-align: start;
      white-space: nowrap;
      cursor: pointer;
    }

    .column.sorted {
      color: var(--color-accent);
    }

    .fielded .text,
    .fielded .words {
      display: contents;
    }

    .fielded .name {
      grid-column: title;
      grid-row: 1;
    }

    .fielded .word,
    .fielded .state {
      grid-row: 1;
      justify-self: start;
    }

    .fielded .word {
      color: var(--color-muted);
      font-size: 0.875rem;
      overflow-wrap: anywhere;
    }

    .fielded .word::before {
      content: none;
    }

    .fielded .number {
      justify-self: end;
      font-variant-numeric: tabular-nums;
      text-align: end;
    }

    .fielded .keys {
      grid-column: keys;
      grid-row: 1;
    }

    .fielded .box {
      grid-column: box;
      grid-row: 1;
    }
  }
</style>

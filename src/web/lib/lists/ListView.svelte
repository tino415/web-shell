<script lang="ts">
  import { untrack } from "svelte";
  import type { Buffer, Editor } from "../kernel/contract";
  import { keepFocus } from "../screen/keep-focus";
  import type { ListContent } from "./list-content.svelte";
  import ListRows from "./ListRows.svelte";
  import { runActionOnMarked, runRow } from "./open-list";

  interface Props {
    editor: Editor;
    buffer: Buffer;
  }

  let { editor, buffer }: Props = $props();

  const filterShownAbove = 12;

  const list = $derived(buffer.content as ListContent);
  const showsFilter = $derived(
    list.filterIsAskedFor || list.filter !== "" || list.rows.length > filterShownAbove,
  );

  let rows: ListRows;
  let filterField: HTMLInputElement | undefined = $state();

  $effect(() => {
    if (list.filterHasTheKeys) filterField?.focus();
  });

  export function focus(): void {
    if (untrack(() => list.filterHasTheKeys)) filterField?.focus();
    else rows.focus();
  }
</script>

<div class="list" data-testid="list-view">
  <div class={["top", { fielded: list.fields.length > 0 }]}>
    <h2 class="title">{list.title}</h2>
    {#if showsFilter}
      <input
        bind:this={filterField}
        class="filter"
        data-testid="list-filter"
        type="search"
        placeholder="Filter"
        aria-label="Filter"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        value={list.filter}
        oninput={(event) => list.setFilter(event.currentTarget.value)}
        onfocus={() => (list.filterHasTheKeys = true)}
        onblur={() => (list.filterHasTheKeys = false)}
      />
    {/if}
  </div>
  <ListRows bind:this={rows} {list} onRun={(row) => void runRow(editor, row)} />
  {#if list.markedRows.length > 0}
    <div class="actions" role="toolbar" aria-label="The marked rows" data-buttons-take-enter>
      <span class="count">
        {list.markedRows.length} marked{#if list.hiddenMarks > 0}, {list.hiddenMarks} hidden{/if}
      </span>
      {@render button("All", () => list.markEveryVisibleRow())}
      {@render button("Clear", () => list.unmarkAll())}
      {#each list.actions as action (action)}
        {@render button(action.label, () => void runActionOnMarked(editor, list, action), {
          losesWork: action.losesWork,
          isGrey: action.needsOneRow && list.markedRows.length !== 1,
        })}
      {/each}
    </div>
  {/if}
</div>

{#snippet button(
  label: string,
  onTap: () => void,
  { losesWork = false, isGrey = false }: { losesWork?: boolean; isGrey?: boolean } = {},
)}
  <button
    type="button"
    class={{ "loses-work": losesWork }}
    disabled={isGrey}
    onpointerdown={keepFocus}
    onclick={onTap}
  >
    {label}
  </button>
{/snippet}

<style>
  .list {
    display: flex;
    flex-direction: column;
    block-size: 100%;
    min-block-size: 0;
  }

  .top {
    display: contents;
  }

  .title {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    font-size: 1rem;
  }

  .filter {
    margin: 0 var(--space-3) var(--space-2);
    min-block-size: var(--size-tap);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
  }

  .actions {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border-block-start: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .count {
    margin-inline-end: auto;
    padding-inline: var(--space-1);
    color: var(--color-muted);
    font-size: 0.8125rem;
    white-space: nowrap;
  }

  .actions button {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: inherit;
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .actions button:disabled {
    color: var(--color-muted);
    cursor: default;
    opacity: 0.6;
  }

  .actions .loses-work {
    color: var(--color-fail);
  }

  @media (width < 720px) {
    .filter {
      order: 1;
      margin-block: var(--space-2);
    }

    .actions {
      order: 2;
    }
  }

  @media (width >= 720px) {
    .top.fielded {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .top.fielded .filter {
      inline-size: 220px;
      margin-block: var(--space-1);
    }
  }
</style>

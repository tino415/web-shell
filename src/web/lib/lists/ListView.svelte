<script lang="ts">
  import type { Buffer, Editor } from "../kernel/contract";
  import type { ListContent } from "./list-content.svelte";
  import { runRow } from "./open-list";

  interface Props {
    editor: Editor;
    buffer: Buffer;
  }

  let { editor, buffer }: Props = $props();

  const filterShownAbove = 12;

  const list = $derived(buffer.content as ListContent);

  let rowsElement: HTMLElement | undefined = $state();

  $effect(() => {
    const row = rowsElement?.querySelectorAll<HTMLElement>(".row")[list.cursor];
    row?.scrollIntoView?.({ block: "nearest" });
  });

  export function focus(): void {
    rowsElement?.focus({ preventScroll: true });
  }

  function tap(index: number) {
    list.setCursor(index);
    void runRow(editor, list.visibleRows[index]);
  }
</script>

<div class="list" data-testid="list-view">
  <h2 class="title">{list.title}</h2>
  {#if list.rows.length > filterShownAbove}
    <input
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
    />
  {/if}
  <ul class="rows" bind:this={rowsElement} tabindex="-1" role="listbox" aria-label={list.title}>
    {#each list.visibleRows as row, index (index)}
      <li
        class={["row", { runnable: row.run !== undefined }]}
        role="option"
        aria-selected={index === list.cursor}
        onclick={() => tap(index)}
        onkeydown={() => undefined}
      >
        <span class="text">
          <span class="row-title">{row.title}</span>
          {#if row.detail}
            <span class="detail">{row.detail}</span>
          {/if}
        </span>
        {#if row.keys}
          <span class="keys">{row.keys}</span>
        {/if}
      </li>
    {/each}
  </ul>
</div>

<style>
  .list {
    display: flex;
    flex-direction: column;
    block-size: 100%;
    min-block-size: 0;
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

  .text {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
  }

  .row-title {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .detail {
    color: var(--color-muted);
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }

  .keys {
    flex: 0 0 auto;
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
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

    .filter {
      order: 1;
      margin-block: var(--space-2);
    }
  }
</style>

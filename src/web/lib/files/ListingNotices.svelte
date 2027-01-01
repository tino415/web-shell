<script lang="ts">
  import type { UnopenedReason } from "../../../shared/files";
  import type { FileExplorerState } from "./file-explorer.svelte";
  import { notConnected } from "./not-connected";

  interface Props {
    explorer: FileExplorerState;
  }

  let { explorer }: Props = $props();

  const whyUnopened: Record<UnopenedReason, string> = {
    notConnected,
    missing: "This folder is no longer there.",
    notADirectory: "This is not a folder.",
    denied: "No permission to open this folder.",
  };

  const listing = $derived(explorer.listing);
  const noFileHasTheEnding = $derived(
    explorer.endings.some(({ ending, count }) => ending === explorer.ending && count === 0),
  );

  function whatIsMissing(shownRows: number): string | undefined {
    if (noFileHasTheEnding) return `No ${explorer.ending} files here.`;
    if (shownRows > 0) return undefined;
    const kind = explorer.ending === undefined ? "name" : `${explorer.ending} name`;
    return `No ${kind} here contains “${explorer.nameFilter}”.`;
  }
</script>

{#if listing.shows === "loading"}
  {#if listing.slow}
    <li class="notice">Still asking the machine…</li>
  {/if}
{:else if listing.shows === "failed"}
  <li class="notice">
    <span>Could not read this folder.</span>
    <button type="button" onclick={() => explorer.retry()}>Try again</button>
  </li>
{:else if listing.shows === "unopened"}
  <li class="notice">{whyUnopened[listing.reason]}</li>
{:else}
  {#if listing.received === 0}
    <li class="notice">This folder is empty.</li>
  {:else if listing.received === listing.hidden}
    <li class="notice">
      <span>Only hidden entries here.</span>
      <button type="button" onclick={() => (explorer.showsHidden = true)}>Show hidden</button>
    </li>
  {:else}
    {const nothing = $derived(whatIsMissing(listing.rows.length))}
    {#if nothing}
      <li class="notice">
        <span>{nothing}</span>
        {#if explorer.ending !== undefined}
          <button type="button" onclick={() => (explorer.ending = undefined)}>
            Show all files
          </button>
        {/if}
      </li>
    {/if}
  {/if}
  {#if listing.notDrawn > 0}
    <li class="notice">
      <button type="button" onclick={() => explorer.drawAll()}>
        Show all {listing.rows.length + listing.notDrawn}
      </button>
    </li>
  {/if}
  {#if listing.truncated}
    <li class="notice">
      The machine sent the first {listing.received} entries.
    </li>
  {/if}
{/if}

<style>
  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-4) var(--space-3);
    color: var(--color-muted);
    font-size: 0.875em;
  }

  .notice button {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }
</style>

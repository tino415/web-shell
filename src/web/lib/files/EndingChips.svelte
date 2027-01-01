<script lang="ts">
  import type { FileExplorerState } from "./file-explorer.svelte";

  interface Props {
    explorer: FileExplorerState;
    isHeld?: boolean;
  }

  let { explorer, isHeld = false }: Props = $props();

  const opened = $derived(explorer.listing.shows === "entries");

  function toggle(ending: string) {
    explorer.ending = ending === explorer.ending ? undefined : ending;
  }
</script>

{#each explorer.endings as { ending, count } (ending)}
  <button
    type="button"
    class="ending"
    aria-pressed={ending === explorer.ending}
    disabled={isHeld}
    onclick={() => toggle(ending)}
  >
    {opened ? `${ending} ${count}` : ending}
  </button>
{/each}

<style>
  .ending {
    flex: none;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: none;
    color: var(--color-muted);
    font: inherit;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .ending:disabled {
    cursor: default;
  }

  .ending[aria-pressed="true"] {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 14%, var(--color-surface));
    color: var(--color-text);
  }
</style>

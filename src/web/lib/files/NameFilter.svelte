<script lang="ts">
  import type { FileExplorerState } from "./file-explorer.svelte";

  interface Props {
    explorer: FileExplorerState;
    onStop(): void;
  }

  let { explorer, onStop }: Props = $props();

  let search: HTMLInputElement;

  export function focus() {
    search.focus();
  }

  export function closeTheKeyboard() {
    search.blur();
  }

  function stopOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    onStop();
  }
</script>

<input
  bind:this={search}
  bind:value={explorer.nameFilter}
  class="search"
  type="search"
  aria-label="Part of a name"
  placeholder="Part of a name"
  autocapitalize="off"
  autocomplete="off"
  spellcheck="false"
  enterkeyhint="search"
  onkeydown={stopOnEscape}
/>
<button type="button" class="stop" aria-label="Stop filtering" onclick={onStop}>✕</button>

<style>
  .search {
    box-sizing: border-box;
    flex: 1 1 auto;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
  }

  .stop {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
</style>

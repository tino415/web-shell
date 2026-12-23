<script lang="ts">
  import type { PagerKey } from "./key-sequences";

  let { onKey }: { onKey(key: PagerKey): void } = $props();

  const keys: { key: PagerKey; label: string; name: string }[] = [
    { key: "q", label: "q", name: "q" },
    { key: "Space", label: "Space", name: "Space" },
    { key: "ArrowUp", label: "↑", name: "Up" },
    { key: "ArrowDown", label: "↓", name: "Down" },
    { key: "Enter", label: "⏎", name: "Enter" },
  ];
</script>

<div class="keys" role="toolbar" aria-label="Pager keys">
  {#each keys as { key, label, name } (key)}
    <button type="button" aria-label={name} onclick={() => onKey(key)}>{label}</button>
  {/each}
</div>

<style>
  .keys {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  button {
    min-inline-size: var(--size-tap);
    min-block-size: var(--size-tap);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: calc(var(--radius) - 4px);
    background: var(--color-raised);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    touch-action: manipulation;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  button:active {
    background: var(--color-border);
  }
</style>

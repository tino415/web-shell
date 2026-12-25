<script lang="ts">
  import type { ComposerState } from "./composer-state.svelte";
  import { operatorKeys } from "./operators";

  let { composer }: { composer: ComposerState } = $props();
</script>

<div class="bar" role="group" aria-label="Operators">
  {#each operatorKeys as key (key.text)}
    <button
      type="button"
      class="key operator"
      aria-label={key.name}
      title={key.name}
      onclick={() => composer.addOperator(key.text)}
    >
      {key.text}
    </button>
  {/each}
  <button
    type="button"
    class="key"
    aria-label="Remove last word"
    title="Remove last word"
    disabled={composer.line === ""}
    onclick={() => composer.removeLastWord()}
  >
    ⌫
  </button>
  <button
    type="button"
    class="key"
    aria-label="Clear line"
    title="Clear line"
    disabled={composer.line === "" && !composer.literalOpen}
    onclick={() => composer.clear()}
  >
    ✕
  </button>
</div>

<style>
  .bar {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3) 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .key {
    flex: 1 0 var(--size-tap);
    min-block-size: var(--size-tap);
    padding: 0 var(--space-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-weight: 700;
  }

  .operator {
    color: var(--color-accent);
  }

  .key:disabled {
    color: var(--color-muted);
    opacity: 0.6;
  }
</style>

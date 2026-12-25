<script lang="ts">
  import type { ComposerState } from "./composer-state.svelte";

  let { composer }: { composer: ComposerState } = $props();
  const hintId = $props.id();
</script>

<button
  type="button"
  class={["run", { unfinished: composer.looksUnfinished }]}
  disabled={!composer.canRun}
  aria-describedby={composer.runHeld ? hintId : undefined}
  onclick={() => composer.run()}
>
  <span aria-hidden="true">▶</span>
  {composer.runHeld && composer.looksUnfinished ? "Run anyway" : "Run"}
</button>
{#if composer.runHeld}
  <p class="hint" id={hintId} role="status">
    {#if composer.looksUnfinished}
      This line looks unfinished. Tap Run again to run it as it is.
    {:else}
      The text you were writing is in the line now. Tap Run again to run it.
    {/if}
  </p>
{/if}

<style>
  .run {
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-block-size: var(--size-tap);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius);
    background: var(--color-accent);
    color: var(--color-on-accent);
    font-weight: 600;
  }

  .run.unfinished {
    background: transparent;
    border-style: dashed;
    border-color: var(--color-warn);
    color: var(--color-warn);
  }

  .run:disabled {
    background: var(--color-raised);
    border-color: var(--color-border);
    color: var(--color-muted);
  }

  .hint {
    position: absolute;
    inset-inline: var(--space-3);
    inset-block-end: calc(100% + var(--space-1));
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-warn);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font-size: 0.875em;
  }
</style>

<script lang="ts">
  import type { ComposerState } from "./composer-state.svelte";

  let { composer }: { composer: ComposerState } = $props();
</script>

<button
  type="button"
  class="mode"
  aria-pressed={composer.mode === "type"}
  title={composer.mode === "type" ? "Back to tapping" : "Type with the keyboard"}
  onclick={() => composer.toggleMode()}
>
  <span aria-hidden="true">⌨</span>
  <span class="text">Keyboard</span>
</button>

<style>
  .mode {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .mode[aria-pressed="true"] {
    border-color: var(--color-accent);
    color: var(--color-accent);
  }

  @media (max-width: 640px) {
    .text {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }
</style>

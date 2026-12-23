<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, children }: { title: string; children: Snippet } = $props();
</script>

<main class="frame">
  <div class="card">
    <p class="brand"><img src="/icon.svg" alt="" width="40" height="40" /> web-shell</p>
    <h1>{title}</h1>
    {@render children()}
  </div>
</main>

<style>
  .frame {
    box-sizing: border-box;
    min-block-size: 100dvh;
    display: grid;
    place-items: center;
    padding: calc(var(--space-4) + env(safe-area-inset-top))
      calc(var(--space-4) + env(safe-area-inset-right))
      calc(var(--space-4) + env(safe-area-inset-bottom))
      calc(var(--space-4) + env(safe-area-inset-left));
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    inline-size: min(26rem, 100%);
    padding: var(--space-4);
    box-sizing: border-box;
    border: 1px solid var(--color-border);
    border-radius: calc(var(--radius) * 1.5);
    background: var(--color-surface);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-weight: 600;
  }

  h1 {
    margin: 0;
    font-size: 1.375rem;
  }

  .card :global(p) {
    margin: 0;
    line-height: 1.45;
  }

  .card :global(code) {
    padding: 0 var(--space-1);
    border-radius: 4px;
    background: var(--color-raised);
    font-family: var(--font-mono);
    font-size: 0.9em;
  }

  .card :global(.primary) {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-4);
    border: 0;
    border-radius: var(--radius);
    background: var(--color-accent);
    color: var(--color-on-accent);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .card :global(.primary:disabled) {
    opacity: 0.6;
    cursor: progress;
  }

  .card :global(.error) {
    padding: var(--space-2) var(--space-3);
    border-inline-start: 3px solid var(--color-fail);
    border-radius: 4px;
    background: var(--color-raised);
    color: var(--color-text);
  }

  .card :global(a) {
    color: var(--color-accent);
  }
</style>

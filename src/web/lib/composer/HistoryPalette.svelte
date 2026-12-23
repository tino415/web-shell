<script lang="ts">
  import type { ComposerState } from "./composer-state.svelte";
  import PanelNotice from "./PanelNotice.svelte";

  let { composer }: { composer: ComposerState } = $props();

  const palette = $derived(composer.history);
  let search: HTMLInputElement;

  $effect(() => {
    if (composer.mode === "type") search.focus();
  });

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.stopPropagation();
      palette.close();
    }
  }
</script>

<div class="backdrop" aria-hidden="true" onclick={() => palette.close()}></div>
<div
  class="palette"
  role="dialog"
  aria-modal="true"
  aria-label="History"
  tabindex="-1"
  onkeydown={closeOnEscape}
>
  <header class="head">
    <h2>History</h2>
    <button type="button" class="close" aria-label="Close history" onclick={() => palette.close()}>
      ✕
    </button>
  </header>
  <ul class="lines" aria-label="Matching lines">
    {#each palette.lines as line (line)}
      <li>
        <button type="button" class="line" onclick={() => composer.pickFromHistory(line)}>
          {line}
        </button>
      </li>
    {/each}
  </ul>
  <PanelNotice
    status={palette.results.status}
    offered={palette.results.answer === null ? null : { candidates: palette.lines }}
    onRetry={() => palette.search(palette.query)}
  />
  <input
    bind:this={search}
    class="search"
    type="search"
    aria-label="Search history"
    placeholder="Search history"
    autocapitalize="off"
    autocomplete="off"
    spellcheck="false"
    enterkeyhint="search"
    value={palette.query}
    oninput={(event) => palette.search(event.currentTarget.value)}
  />
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 10;
    background: color-mix(in srgb, var(--color-bg) 60%, transparent);
  }

  .palette {
    position: fixed;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 11;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    inline-size: min(100%, 44rem);
    max-block-size: 85dvh;
    margin-inline: auto;
    padding: var(--space-2) var(--space-3) calc(var(--space-3) + env(safe-area-inset-bottom));
    border: 1px solid var(--color-border);
    border-block-end: 0;
    border-radius: var(--radius) var(--radius) 0 0;
    background: var(--color-surface);
    color: var(--color-text);
    font-family: var(--font-ui);
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  h2 {
    margin: 0;
    font-size: 1em;
  }

  .close {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    border: 0;
    background: none;
  }

  .lines {
    display: flex;
    flex-direction: column-reverse;
    flex: 1 1 auto;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    list-style: none;
  }

  .line {
    box-sizing: border-box;
    inline-size: 100%;
    min-block-size: var(--size-tap);
    padding: var(--space-1) var(--space-2);
    border: 0;
    border-block-start: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
    background: none;
    font-family: var(--font-mono);
    text-align: start;
    overflow-wrap: anywhere;
  }

  .line:active {
    background: var(--color-raised);
  }

  @media (hover: hover) {
    .line:hover {
      background: var(--color-raised);
    }
  }

  .search {
    flex: none;
    min-block-size: var(--size-tap);
    box-sizing: border-box;
    margin-block-start: var(--space-2);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
  }
</style>

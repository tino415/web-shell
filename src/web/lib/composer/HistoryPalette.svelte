<script lang="ts">
  import type { ComposerState } from "./composer-state.svelte";
  import { fitsSavedCommands } from "./line-limit";
  import PanelNotice from "./PanelNotice.svelte";

  let { composer }: { composer: ComposerState } = $props();

  const palette = $derived(composer.history);
  const savedMatching = $derived(
    composer.savedLines.filter((line) => line.includes(palette.query)),
  );
  const unsavedMatching = $derived(palette.lines.filter((line) => !composer.isSaved(line)));
  const savedTitleId = $props.id();
  let dialog: HTMLDivElement;
  let search: HTMLInputElement;

  $effect(() => {
    if (composer.mode === "type") search.focus();
    else dialog.focus();
  });

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape") palette.close();
  }
</script>

<svelte:window onkeydown={closeOnEscape} />

{#snippet lineRow(line: string)}
  <button type="button" class="line" onclick={() => composer.pickFromHistory(line)}>
    {line}
  </button>
  {#if composer.isSaved(line) || fitsSavedCommands(line)}
    <button
      type="button"
      class="keep"
      aria-label={composer.isSaved(line) ? `Remove ${line} from saved` : `Save ${line}`}
      onclick={() => composer.toggleSaved(line)}
    >
      <span aria-hidden="true">{composer.isSaved(line) ? "★" : "☆"}</span>
    </button>
  {/if}
{/snippet}

<div class="backdrop" aria-hidden="true" onclick={() => palette.close()}></div>
<div
  bind:this={dialog}
  class="palette"
  role="dialog"
  aria-modal="true"
  aria-label="History"
  tabindex="-1"
>
  <header>
    <h2>History</h2>
  </header>
  {#if savedMatching.length > 0}
    <section class="saved" aria-labelledby={savedTitleId}>
      <h3 class="saved-title" id={savedTitleId}>Saved</h3>
      <ul class="saved-lines">
        {#each savedMatching as line (line)}
          <li class="row">{@render lineRow(line)}</li>
        {/each}
      </ul>
    </section>
  {/if}
  <ul class="lines" aria-label="Matching lines">
    {#each unsavedMatching as line (line)}
      <li class="row">{@render lineRow(line)}</li>
    {/each}
  </ul>
  <PanelNotice
    status={palette.results.status}
    offered={palette.results.answer === null ? null : { candidates: palette.lines }}
    onRetry={() => palette.search(palette.query)}
  />
  <div class="ask">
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
    <button type="button" class="close" aria-label="Close history" onclick={() => palette.close()}>
      Close
    </button>
  </div>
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

  h2 {
    margin: 0;
    padding-block: var(--space-2);
    font-size: 1em;
  }

  .saved {
    flex: 0 1 auto;
    max-block-size: 35dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    border-block-end: 1px solid var(--color-border);
  }

  .saved-title {
    margin: 0;
    padding-block: var(--space-1);
    color: var(--color-muted);
    font-size: 0.75em;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .saved-lines {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: stretch;
    border-block-start: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
  }

  .lines {
    display: flex;
    flex-direction: column-reverse;
    flex: 1 1000 auto;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    list-style: none;
  }

  .line {
    flex: 1 1 auto;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    padding: var(--space-1) var(--space-2);
    border: 0;
    background: none;
    font-family: var(--font-mono);
    text-align: start;
    overflow-wrap: anywhere;
  }

  .keep {
    flex: none;
    inline-size: var(--size-tap);
    min-block-size: var(--size-tap);
    border: 0;
    background: none;
    color: var(--color-warn);
  }

  .line:active,
  .keep:active {
    background: var(--color-raised);
  }

  @media (hover: hover) {
    .line:hover,
    .keep:hover {
      background: var(--color-raised);
    }
  }

  .ask {
    display: flex;
    flex: none;
    gap: var(--space-2);
    margin-block-start: var(--space-2);
  }

  .search {
    flex: 1 1 auto;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    box-sizing: border-box;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
  }

  .close {
    flex: none;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }
</style>

<script lang="ts">
  import type { ComposerState } from "./composer-state.svelte";

  interface Props {
    composer: ComposerState;
    title: string;
    lines: string[];
    runsAtOnce?: (line: string) => boolean;
  }

  let { composer, title, lines, runsAtOnce = () => true }: Props = $props();
  const titleId = $props.id();
</script>

<section class="ready-lines" aria-labelledby={titleId}>
  <h3 class="title" id={titleId}>
    {title} <span class="count">{lines.length}</span>
  </h3>
  <ul class="rows">
    {#each lines as line (line)}
      <li class="row">
        <button type="button" class="put" onclick={() => composer.putLine(line)}>{line}</button>
        {#if runsAtOnce(line)}
          <button
            type="button"
            class="run-now"
            aria-label="Run {line}"
            disabled={composer.disabled}
            onclick={() => composer.runAtOnce(line)}
          >
            <span aria-hidden="true">▶</span>
          </button>
        {/if}
      </li>
    {/each}
  </ul>
</section>

<style>
  .ready-lines {
    padding-inline: var(--space-3);
  }

  .title {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding-block: var(--space-2) var(--space-1);
    background: var(--color-bg);
    color: var(--color-muted);
    font-size: 0.75em;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .count {
    padding: 0 var(--space-2);
    border-radius: 999px;
    background: var(--color-raised);
    letter-spacing: 0;
  }

  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: stretch;
    border-block-end: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
  }

  .put {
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

  .run-now {
    flex: none;
    inline-size: var(--size-tap);
    min-block-size: var(--size-tap);
    border: 0;
    border-inline-start: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
    background: none;
    color: var(--color-ok);
  }

  .run-now:disabled {
    color: var(--color-muted);
  }

  .put:active,
  .run-now:active {
    background: var(--color-raised);
  }
</style>

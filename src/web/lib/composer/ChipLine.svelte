<script lang="ts">
  import { chipRoleNames } from "./chips";
  import type { ComposerState } from "./composer-state.svelte";

  let { composer }: { composer: ComposerState } = $props();

  function typeIntoPlainLine(event: Event & { currentTarget: HTMLTextAreaElement }) {
    const field = event.currentTarget;
    composer.typed(field.value, field.selectionStart);
  }

  function moveIntoPlainLine(event: Event & { currentTarget: HTMLTextAreaElement }) {
    composer.moveCursor(event.currentTarget.selectionStart);
  }
</script>

{#snippet insertionPoint()}
  {#if composer.swipePreview !== null}
    <span class="chip to-be-added" data-role={composer.swipePreview.kind} aria-hidden="true">
      {composer.lineAround(composer.swipePreview).word}
    </span>
  {/if}
  <span class="caret" aria-hidden="true"></span>
{/snippet}

{#if composer.chips === null}
  <textarea
    class="plain"
    aria-label="Command line"
    rows="2"
    autocapitalize="off"
    autocomplete="off"
    spellcheck="false"
    value={composer.line}
    oninput={typeIntoPlainLine}
    onclick={moveIntoPlainLine}
    onkeyup={moveIntoPlainLine}></textarea>
{:else}
  <div class="chips" role="group" aria-label="Command line">
    {#each composer.chips as chip, index (chip.token.start)}
      {#if index === composer.caret}
        {@render insertionPoint()}
      {/if}
      {#if index !== composer.chipBeingBuilt || composer.swipePreview === null}
        <button
          type="button"
          class={["chip", { building: index === composer.chipBeingBuilt }]}
          data-role={chip.role}
          aria-pressed={composer.selectedChip?.token.start === chip.token.start}
          aria-label="{chip.token.text}, {chipRoleNames[chip.role]}"
          onclick={() => composer.selectChip(chip.token.start)}
        >
          {chip.token.text}
        </button>
      {/if}
    {/each}
    {#if composer.caret >= composer.chips.length}
      {@render insertionPoint()}
      {#if composer.chips.length === 0 && composer.swipePreview === null}
        <span class="placeholder">Pick a command below</span>
      {/if}
    {:else}
      <button
        type="button"
        class="to-end"
        aria-label="Insertion point to the end"
        onclick={() => composer.moveCursorToEnd()}
      >
        ⇥
      </button>
    {/if}
  </div>
{/if}

<style>
  .chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    min-block-size: var(--size-tap);
  }

  .chip {
    --chip-color: var(--color-text);
    min-block-size: var(--size-tap);
    max-inline-size: 100%;
    padding: 0 var(--space-2);
    border: 1px solid color-mix(in srgb, var(--chip-color) 35%, transparent);
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--chip-color) 10%, var(--color-surface));
    color: var(--chip-color);
    font-family: var(--font-mono);
    text-align: start;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .chip[data-role="command"] {
    --chip-color: var(--color-kind-command);
    font-weight: 600;
  }
  .chip[data-role="subcommand"] {
    --chip-color: var(--color-kind-subcommand);
  }
  .chip[data-role="flag"] {
    --chip-color: var(--color-kind-flag);
  }
  .chip[data-role="directory"] {
    --chip-color: var(--color-kind-directory);
  }
  .chip[data-role="file"] {
    --chip-color: var(--color-kind-file);
  }
  .chip[data-role="variable"],
  .chip[data-role="assignment"] {
    --chip-color: var(--color-kind-variable);
  }
  .chip[data-role="host"] {
    --chip-color: var(--color-kind-host);
  }
  .chip[data-role="value"] {
    --chip-color: var(--color-kind-value);
  }
  .chip[data-role="comment"] {
    --chip-color: var(--color-muted);
    font-style: italic;
  }

  .chip[data-role="operator"],
  .chip[data-role="redirect"] {
    min-inline-size: var(--size-tap);
    border-radius: 999px;
    border-style: solid;
    background: var(--color-raised);
    font-weight: 700;
    text-align: center;
  }
  .chip[data-role="operator"] {
    --chip-color: var(--color-accent);
  }
  .chip[data-role="redirect"] {
    --chip-color: var(--color-warn);
  }

  .chip.building {
    border-style: dashed;
  }

  .chip.to-be-added {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    border-color: var(--color-accent);
    border-style: dashed;
    opacity: 0.85;
  }

  .chip[aria-pressed="true"] {
    background: var(--chip-color);
    border-color: var(--chip-color);
    color: var(--color-surface);
  }

  .caret {
    inline-size: 2px;
    block-size: 1.5em;
    border-radius: 1px;
    background: var(--color-accent);
    animation: blink 1.1s steps(1) infinite;
  }

  @keyframes blink {
    50% {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .caret {
      animation: none;
    }
  }

  .placeholder {
    color: var(--color-muted);
  }

  .to-end {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-muted);
  }

  .plain {
    box-sizing: border-box;
    inline-size: 100%;
    min-block-size: var(--size-tap);
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
    resize: vertical;
  }
</style>

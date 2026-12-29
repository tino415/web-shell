<script lang="ts">
  import type { Editor } from "../kernel/contract";
  import { formatKeySequence } from "../kernel/keys";
  import { keepFocus } from "./keep-focus";

  interface Props {
    editor: Editor;
  }

  let { editor }: Props = $props();
</script>

<button
  type="button"
  class="backdrop"
  aria-label="Cancel the keys"
  data-testid="prefix-backdrop"
  onpointerdown={keepFocus}
  onclick={() => editor.keys.cancel()}
></button>
<section class="sheet" data-testid="prefix-sheet" aria-labelledby="prefix-sheet-title">
  <header class="header">
    <h2 id="prefix-sheet-title" class="title">{formatKeySequence(editor.keys.pending)}</h2>
    <button
      type="button"
      class="cancel"
      onpointerdown={keepFocus}
      onclick={() => editor.keys.cancel()}
    >
      Cancel
    </button>
  </header>
  <div class="choices">
    {#each editor.keys.continuations as choice (choice.key)}
      <button
        type="button"
        class="choice"
        data-key={choice.key}
        onpointerdown={keepFocus}
        onclick={() => editor.keys.pressFromButton(choice.key)}
      >
        <span class="key">{choice.key}</span>
        <span class="label">{choice.isPrefix ? `${choice.label}…` : choice.label}</span>
      </button>
    {/each}
  </div>
</section>

<style>
  .backdrop {
    position: absolute;
    inset: 0;
    z-index: 5;
    border: none;
    background: color-mix(in srgb, var(--color-bg) 50%, transparent);
  }

  .sheet {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 6;
    display: flex;
    flex-direction: column;
    max-block-size: 70%;
    background: var(--color-surface);
    border-block-start: 1px solid var(--color-border);
    border-radius: var(--radius) var(--radius) 0 0;
  }

  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2) var(--space-1) var(--space-3);
  }

  .title {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 1rem;
  }

  .cancel {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }

  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(6rem, 1fr));
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2) var(--space-2);
    overflow-y: auto;
  }

  .choice {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    min-block-size: calc(var(--size-tap) * 1.5);
    padding: var(--space-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
    touch-action: manipulation;
  }

  .key {
    font-family: var(--font-mono);
    font-size: 1.125rem;
    font-weight: 600;
  }

  .label {
    color: var(--color-muted);
    font-size: 0.75rem;
    text-align: center;
    overflow-wrap: anywhere;
  }
</style>

<script lang="ts">
  import type { PickedWord } from "../output/picked-word";

  interface Props {
    word: PickedWord;
    onPress(): void;
    onAdd(text: string): void;
    onCopy(text: string): void;
    onClose(): void;
  }

  let { word, onPress, onAdd, onCopy, onClose }: Props = $props();

  const choices = $derived([...new Set([word.text, ...word.parts])]);
  let chosen = $derived(word.text);
  const isWebAddress = $derived(/^https?:\/\//.test(chosen));
</script>

<div class="picked" role="group" aria-label="Picked word" onpointerdowncapture={onPress}>
  <div class="choices">
    {#each choices as choice (choice)}
      <button
        type="button"
        class="choice"
        aria-pressed={choice === chosen}
        onclick={() => (chosen = choice)}
      >
        {choice}
      </button>
    {/each}
  </div>
  <div class="uses">
    <button type="button" class="use add" onclick={() => onAdd(chosen)}>Add to line</button>
    <button type="button" class="use" onclick={() => onCopy(chosen)}>Copy</button>
    {#if isWebAddress}
      <a class="use" href={chosen} target="_blank" rel="noopener noreferrer">Open</a>
    {/if}
    <button type="button" class="use" aria-label="Close" onclick={onClose}>
      <span aria-hidden="true">✕</span>
    </button>
  </div>
</div>

<style>
  .picked {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-block-start: 1px solid var(--color-border);
    background: var(--color-raised);
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    max-block-size: 9rem;
    overflow-y: auto;
  }

  .choice {
    min-block-size: var(--size-tap);
    max-inline-size: 100%;
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    text-align: start;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .choice[aria-pressed="true"] {
    border-color: var(--color-accent);
    color: var(--color-accent);
  }

  .uses {
    display: flex;
    gap: var(--space-2);
  }

  .use {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }

  .use.add {
    flex: 1 1 auto;
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
    font-weight: 600;
  }
</style>

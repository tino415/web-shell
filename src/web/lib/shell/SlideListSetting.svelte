<script lang="ts">
  import type { SlideList } from "../picker/slide-list";

  interface Props {
    list: SlideList;
    onChange(list: SlideList): void;
  }

  let { list, onChange }: Props = $props();

  const says: Record<SlideList, string> = {
    all: "Every name: up and down by letter, slide left for single names",
    fits: "Only what fits the screen, the most used first",
  };
</script>

<div class="slide-list" role="group" aria-label="Slide list">
  <div class="choices">
    <button type="button" aria-pressed={list === "all"} onclick={() => onChange("all")}>
      Everything
    </button>
    <button type="button" aria-pressed={list === "fits"} onclick={() => onChange("fits")}>
      What fits
    </button>
  </div>
  <p class="now" role="status">{says[list]}</p>
</div>

<style>
  .slide-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .choices {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }

  button {
    min-block-size: var(--size-tap);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-accent);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  button[aria-pressed="true"] {
    border-color: var(--color-accent);
    background: var(--color-raised);
  }

  .now {
    margin: 0;
    color: var(--color-muted);
    font-size: 0.8125rem;
  }
</style>

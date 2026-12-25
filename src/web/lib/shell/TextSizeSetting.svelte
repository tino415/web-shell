<script lang="ts">
  import { largerThan, smallerThan, type TextSize } from "../terminal/text-size";

  interface Props {
    size: TextSize;
    columns: number;
    onChange(size: TextSize): void;
  }

  let { size, columns, onChange }: Props = $props();

  const sample =
    "drwxr-xr-x  5 me users   4096 Dec 24 22:10 src\n" +
    "-rw-r--r--  1 me users   1284 Dec 25 09:15 package.json";
  const smaller = $derived(smallerThan(size));
  const larger = $derived(largerThan(size));

  function change(to: TextSize | undefined) {
    if (to !== undefined) onChange(to);
  }
</script>

<div class="text-size" role="group" aria-label="Text size">
  <div class="steps">
    <button
      type="button"
      aria-label="Smaller text"
      aria-disabled={smaller === undefined}
      onclick={() => change(smaller)}
    >
      A−
    </button>
    <button
      type="button"
      aria-label="Larger text"
      aria-disabled={larger === undefined}
      onclick={() => change(larger)}
    >
      A+
    </button>
  </div>
  <p class="now" role="status">Size {size}, {columns} columns</p>
  <p class="sample" aria-hidden="true">{sample}</p>
</div>

<style>
  .text-size {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .steps {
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

  button[aria-disabled="true"] {
    color: var(--color-muted);
    cursor: default;
  }

  .now {
    margin: 0;
    color: var(--color-muted);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }

  .sample {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--terminal-fg);
    font-family: var(--font-mono);
    font-size: var(--terminal-font-size);
    line-height: 1.2;
    white-space: pre;
    overflow: hidden;
  }
</style>

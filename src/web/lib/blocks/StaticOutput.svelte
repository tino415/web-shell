<script lang="ts">
  import type { RenderedOutput } from "../output/rendered-output";

  let { output }: { output: RenderedOutput } = $props();

  const foldAbove = 40;
  const foldedLines = 20;
  let expanded = $state(false);

  const folds = $derived(output.lines.length > foldAbove);
  const shown = $derived(folds && !expanded ? output.lines.slice(-foldedLines) : output.lines);
</script>

{#if folds}
  <button
    type="button"
    class="fold"
    aria-expanded={expanded}
    onclick={() => (expanded = !expanded)}
  >
    {expanded
      ? "Show only the last lines"
      : `Show all ${output.lines.length} lines (${output.lines.length - foldedLines} hidden)`}
  </button>
{/if}
<div class="output" style:--cols={output.cols}>
  {#each shown as line, index (index)}
    <div class="line">
      {#each line as run, runIndex (runIndex)}<span style={run.style || undefined}>
          {run.text}
        </span>{:else}<br />{/each}
    </div>
  {/each}
</div>

<style>
  .output {
    max-inline-size: calc(var(--cols) * 1ch);
    font-family: var(--font-mono);
    font-size: var(--terminal-font-size);
    line-height: 1.2;
    color: var(--terminal-fg);
    white-space: pre-wrap;
    word-break: break-all;
    user-select: text;
    -webkit-user-select: text;
  }

  .fold {
    display: block;
    inline-size: 100%;
    min-block-size: var(--size-tap);
    margin-block-end: var(--space-2);
    padding: 0 var(--space-3);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-accent);
    font: inherit;
    font-size: 0.875rem;
    text-align: start;
    cursor: pointer;
  }
</style>

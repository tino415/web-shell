<script lang="ts">
  import { indexOfBoxAt, offsetInLineAt, rangeOfLineText } from "../output/line-ranges";
  import { pickWordAt } from "../output/picked-word";
  import { clearPickedWordIn, showPickedWord } from "../output/picked-word-highlight";
  import type { RenderedOutput } from "../output/rendered-output";
  import { textIsSelected } from "../output/text-is-selected";
  import type { TappedWord } from "../output/word-pick.svelte";

  interface Props {
    output: RenderedOutput;
    unwrapped: boolean;
    onPickWord(tapped: TappedWord): void;
  }

  let { output, unwrapped, onPickWord }: Props = $props();

  const foldAbove = 40;
  const foldedLines = 20;
  let expanded = $state(false);
  let outputElement: HTMLDivElement;
  let textWasSelected = false;
  let pressedWithMouse = false;

  const folds = $derived(output.lines.length > foldAbove);
  const shown = $derived(folds && !expanded ? output.lines.slice(-foldedLines) : output.lines);

  function toggleFold() {
    expanded = !expanded;
    clearPickedWordIn(outputElement);
  }

  function rememberPress(event: PointerEvent) {
    pressedWithMouse = event.pointerType === "mouse";
    textWasSelected = textIsSelected();
  }

  function pickTappedWord(event: MouseEvent) {
    if (textWasSelected || textIsSelected()) return;
    const line = lineUnder(event);
    if (!line) return;
    const offset = offsetInLineAt(line, event.clientX, event.clientY);
    const word = offset === undefined ? undefined : pickWordAt(line.textContent ?? "", offset);
    if (word === undefined) return;
    const range = rangeOfLineText(line, word.start, word.end);
    const tappedBox = indexOfBoxAt(range, event.clientX, event.clientY);
    if (tappedBox === -1) return;
    showPickedWord(range);
    onPickWord({
      word,
      withMouse: pressedWithMouse,
      box: () => range.getClientRects()[tappedBox],
    });
  }

  function lineUnder(event: MouseEvent): HTMLElement | null {
    return event.target instanceof Element ? event.target.closest<HTMLElement>(".line") : null;
  }
</script>

{#if folds}
  <button type="button" class="fold" aria-expanded={expanded} onclick={toggleFold}>
    {expanded
      ? "Show only the last lines"
      : `Show all ${output.lines.length} lines (${output.lines.length - foldedLines} hidden)`}
  </button>
{/if}
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  class={["output", { unwrapped }]}
  bind:this={outputElement}
  onpointerdown={rememberPress}
  onclick={pickTappedWord}
>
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
    font-family: var(--font-mono);
    font-size: var(--terminal-font-size);
    line-height: 1.2;
    color: var(--terminal-fg);
    white-space: pre-wrap;
    word-break: break-all;
    user-select: text;
    -webkit-user-select: text;
  }

  .output.unwrapped {
    overflow: auto hidden;
    overscroll-behavior-x: contain;
    white-space: pre;
    word-break: normal;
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

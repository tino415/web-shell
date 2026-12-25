<script lang="ts">
  import { tick } from "svelte";
  import type { FoundText } from "../output/find-in-output";
  import { clearFoundTextIn, showFoundText } from "../output/found-text-highlight";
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
  const sidewaysLeadPx = 32;
  let expanded = $state(false);
  let found = $state.raw<FoundText | undefined>(undefined);
  let outputElement: HTMLDivElement;
  let textWasSelected = false;
  let pressedWithMouse = false;

  const folds = $derived(output.lines.length > foldAbove);
  const shown = $derived(folds && !expanded ? output.lines.slice(-foldedLines) : output.lines);
  const firstShown = $derived(output.lines.length - shown.length);

  $effect(() => {
    const element = outputElement;
    return () => {
      found = undefined;
      clearFoundTextIn(element);
    };
  });

  export async function reveal(text: FoundText): Promise<boolean> {
    if (text.line < firstShown) toggleFold();
    found = text;
    await tick();
    if (found !== text) return false;
    const line = lineOf(text);
    if (line === undefined) return false;
    const lit = rangeOfLineText(line, text.start, text.end);
    showFoundText(lit);
    showSideways(lit);
    line.focus({ preventScroll: true });
    return true;
  }

  export function boxOfFoundText(): DOMRect | undefined {
    if (found === undefined) return undefined;
    const line = lineOf(found);
    return line && rangeOfLineText(line, found.start, found.end).getBoundingClientRect();
  }

  function toggleFold() {
    expanded = !expanded;
    found = undefined;
    clearPickedWordIn(outputElement);
    clearFoundTextIn(outputElement);
  }

  function lineOf(text: FoundText): HTMLElement | undefined {
    const line = outputElement.children.item(text.line - firstShown);
    return line instanceof HTMLElement ? line : undefined;
  }

  function showSideways(lit: Range) {
    const box = lit.getBoundingClientRect();
    const view = outputElement.getBoundingClientRect();
    if (box.left >= view.left && box.right <= view.right) return;
    const lead = Math.max(0, Math.min(sidewaysLeadPx, view.width - box.width));
    outputElement.scrollLeft += box.left - view.left - lead;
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
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_no_noninteractive_tabindex -->
<div
  class={["output", { unwrapped }]}
  bind:this={outputElement}
  onpointerdown={rememberPress}
  onclick={pickTappedWord}
>
  {#each shown as line, index (index)}
    <div class="line" tabindex={firstShown + index === found?.line ? -1 : undefined}>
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

  .unwrapped .line {
    min-inline-size: max-content;
  }

  .line:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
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

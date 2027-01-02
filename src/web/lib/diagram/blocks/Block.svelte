<script lang="ts">
  import { act } from "../act";
  import { spanKey, type Slot, type Step } from "../diagram";
  import type { DiagramController } from "../diagram-controller.svelte";
  import { shownSectionLabel } from "../section-label";
  import Block from "./Block.svelte";
  import { edgeColor } from "./edges";
  import { foldedCallSlots } from "./nesting";
  import SlotHole from "./SlotHole.svelte";
  import Stack from "./Stack.svelte";

  let {
    controller,
    step,
    inField = false,
  }: { controller: DiagramController; step: Step; inField?: boolean } = $props();

  const selected = $derived(controller.isSelected(step));

  function openedCalls(slots: Slot[]): Step[] {
    return foldedCallSlots(slots)
      .filter((slot) => controller.opened[spanKey(slot)])
      .map((slot) => slot.call);
  }
</script>

{#snippet holes(slots: Slot[])}
  {#each slots as slot (spanKey(slot))}
    <SlotHole {controller} {slot} depth={1} />
  {/each}
{/snippet}

{#snippet openedUnder(slots: Slot[])}
  {#each openedCalls(slots) as call (spanKey(call))}
    <div class="opened"><Block {controller} step={call} inField /></div>
  {/each}
{/snippet}

<div
  class={["block", { selected }]}
  style:--edge={edgeColor(step.type, inField)}
  data-testid="step"
  data-step={step.head}
>
  <button
    class="title"
    data-testid="step-title"
    aria-pressed={selected}
    onclick={() => act(controller.editor, () => controller.toggleSelected(step))}
  >
    {#if step.type === "text"}
      <code>{step.text}</code>
    {:else}
      {step.title}
    {/if}
  </button>
  {@render holes(step.slots)}
  {@render openedUnder(step.slots)}
  {#each step.sections as section, index (index)}
    <div class="section" data-testid="section" data-section={section.label}>
      {#if shownSectionLabel(step, section)}<span class="label">
          {shownSectionLabel(step, section)}
        </span>{/if}
      {@render holes(section.slots)}
      {@render openedUnder(section.slots)}
      <div class="inner"><Stack {controller} body={section.body} /></div>
    </div>
  {/each}
</div>

<style>
  .block {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 5px;
    min-width: 0;
    padding: 0 7px;
    border-radius: 9px;
    background: var(--edge);
    box-shadow: var(--block-edge);
    color: var(--color-diagram-on-fill);
  }

  .block :global(:focus-visible) {
    outline-color: var(--color-diagram-on-fill);
  }

  .block.selected {
    position: relative;
    z-index: 1;
    box-shadow: var(--block-ring);
  }

  .title {
    min-height: var(--field-zone);
    min-width: var(--size-tap);
    max-width: 100%;
    padding: 6px 0;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 600;
    text-align: left;
    overflow-wrap: anywhere;
  }

  code {
    font-family: var(--font-mono);
    font-weight: normal;
    white-space: pre-wrap;
  }

  .section {
    display: contents;
  }

  .label {
    overflow-wrap: anywhere;
  }

  .opened,
  .inner {
    flex: 0 0 100%;
    min-width: 0;
    padding-bottom: var(--space-1);
  }
</style>

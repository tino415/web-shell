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

  let { controller, step }: { controller: DiagramController; step: Step } = $props();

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
    <div class="opened"><Block {controller} step={call} /></div>
  {/each}
{/snippet}

<div
  class={["block", { selected, armed: step.sections.length > 0 }]}
  style:--edge={edgeColor(step.type)}
  data-testid="step"
  data-step={step.head}
>
  <div class="line">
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
  </div>
  {@render openedUnder(step.slots)}
  {#each step.sections as section, index (index)}
    <div class="section" data-testid="section" data-section={section.label}>
      {#if shownSectionLabel(step, section) || section.slots.length > 0}
        <div class="line">
          {#if shownSectionLabel(step, section)}<span class="label">
              {shownSectionLabel(step, section)}
            </span>{/if}
          {@render holes(section.slots)}
        </div>
      {/if}
      {@render openedUnder(section.slots)}
      <div class="inner"><Stack {controller} body={section.body} /></div>
    </div>
  {/each}
</div>

<style>
  .block {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--color-border);
    border-left: var(--space-1) solid var(--edge);
    background: var(--color-surface);
  }

  :global(.stack) > :global(.block) + .block {
    border-top-width: 0;
  }

  .block.armed {
    border-bottom: var(--space-1) solid var(--edge);
  }

  .block.selected {
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
  }

  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
  }

  .title {
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    max-width: 100%;
    padding: 0 var(--space-1);
    border: none;
    background: transparent;
    color: var(--color-text);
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

  .label {
    color: var(--color-muted);
    overflow-wrap: anywhere;
  }

  .opened {
    padding: var(--space-1) 0;
  }

  .section {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .inner {
    padding-left: var(--space-2);
    min-width: 0;
  }
</style>

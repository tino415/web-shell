<script lang="ts">
  import { act } from "./act";
  import { edgeColor } from "./blocks/edges";
  import { spanKey, type Slot, type Step } from "./diagram";
  import type { DiagramController } from "./diagram-controller.svelte";
  import { shownSectionLabel } from "./section-label";
  import SlotChip from "./SlotChip.svelte";
  import StepCard from "./StepCard.svelte";
  import StepList from "./StepList.svelte";

  let {
    controller,
    step,
    inField = false,
  }: { controller: DiagramController; step: Step; inField?: boolean } = $props();

  const selected = $derived(controller.isSelected(step));

  function openedCalls(slots: Slot[]): Step[] {
    return slots
      .filter((slot) => slot.call && controller.opened[spanKey(slot)])
      .map((slot) => slot.call as Step);
  }
</script>

{#snippet fields(slots: Slot[])}
  {#each slots as slot (spanKey(slot))}
    <SlotChip {controller} {slot} />
  {/each}
  {#each openedCalls(slots) as call (spanKey(call))}
    <div class="under"><StepCard {controller} step={call} inField /></div>
  {/each}
{/snippet}

<div
  class={["step", { selected }]}
  style:--edge={edgeColor(step.type, inField)}
  data-testid="step"
  data-step={step.head}
>
  <button
    class="head"
    aria-pressed={selected}
    onclick={() => act(controller.editor, () => controller.toggleSelected(step))}
  >
    {#if step.type === "text"}
      <code>{step.text}</code>
    {:else}
      <span class="title">{step.title}</span>
    {/if}
  </button>
  {@render fields(step.slots)}
  {#each step.sections as section, index (index)}
    {#if shownSectionLabel(step, section)}<span class="label">
        {shownSectionLabel(step, section)}
      </span>{/if}
    {@render fields(section.slots)}
    <div class="under"><StepList {controller} body={section.body} /></div>
  {/each}
</div>

<style>
  .step {
    --zone-reach: calc((var(--size-tap) - var(--size-field)) / 2);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: calc(2 * var(--zone-reach)) 6px;
    min-width: 0;
    padding: 6px var(--space-2);
    border: 1px solid var(--color-border);
    border-left: 3px solid var(--edge);
    border-radius: var(--radius);
    background: var(--color-surface);
  }

  .step.selected {
    border-block-color: var(--color-accent);
    border-right-color: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
  }

  .head {
    display: flex;
    align-items: center;
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    max-width: 100%;
    margin-block: calc(-1 * var(--zone-reach));
    padding: var(--zone-reach) 0;
    border: none;
    background: transparent;
    color: var(--color-text);
    font: inherit;
    text-align: left;
  }

  .title {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  code {
    font-family: var(--font-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .label {
    color: var(--color-muted);
  }

  .under {
    flex: 0 0 100%;
    min-width: 0;
    margin-top: calc(-1 * var(--zone-reach));
  }
</style>

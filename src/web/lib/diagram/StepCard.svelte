<script lang="ts">
  import { act } from "./act";
  import { spanKey, type Slot, type Step } from "./diagram";
  import type { DiagramController } from "./diagram-controller.svelte";
  import { shownSectionLabel } from "./section-label";
  import SlotChip from "./SlotChip.svelte";
  import StepCard from "./StepCard.svelte";
  import StepList from "./StepList.svelte";

  let { controller, step }: { controller: DiagramController; step: Step } = $props();

  const selected = $derived(controller.isSelected(step));

  function openedCalls(slots: Slot[]): Step[] {
    return slots
      .filter((slot) => slot.call && controller.opened[spanKey(slot)])
      .map((slot) => slot.call as Step);
  }
</script>

{#snippet slotRow(slots: Slot[])}
  {#if slots.length > 0}
    <div class="slots">
      {#each slots as slot (spanKey(slot))}
        <SlotChip {controller} {slot} />
      {/each}
    </div>
    {#each openedCalls(slots) as call (spanKey(call))}
      <div class="opened"><StepCard {controller} step={call} /></div>
    {/each}
  {/if}
{/snippet}

<div class={["step", { selected }]} data-testid="step" data-step={step.head}>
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
  {@render slotRow(step.slots)}
  {#each step.sections as section, index (index)}
    <div class="section">
      {#if shownSectionLabel(step, section)}<span class="label">
          {shownSectionLabel(step, section)}
        </span>{/if}
      {@render slotRow(section.slots)}
      <StepList {controller} body={section.body} />
    </div>
  {/each}
</div>

<style>
  .step {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
  }

  .step.selected {
    border-color: var(--color-accent);
  }

  .head {
    display: flex;
    align-items: center;
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    padding: 0;
    border: none;
    background: transparent;
    color: var(--color-text);
    font: inherit;
    text-align: left;
  }

  .title {
    font-weight: 600;
  }

  code {
    font-family: var(--font-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .label {
    color: var(--color-muted);
  }

  .slots {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  .section {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding-left: var(--space-3);
  }

  .opened {
    padding-left: var(--space-3);
  }
</style>

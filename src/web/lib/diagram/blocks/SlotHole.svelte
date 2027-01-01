<script lang="ts">
  import { act } from "../act";
  import type { Slot } from "../diagram";
  import type { DiagramController } from "../diagram-controller.svelte";
  import SlotChip from "../SlotChip.svelte";
  import CallBlock from "./CallBlock.svelte";
  import { drawnInPlace } from "./nesting";

  let { controller, slot, depth }: { controller: DiagramController; slot: Slot; depth: number } =
    $props();

  const name = $derived(slot.parameter?.name ?? slot.label);
</script>

{#if drawnInPlace(slot, depth)}
  <span class="hole">
    {#if name}<span class="name">{name}</span>{/if}
    <CallBlock {controller} {slot} call={slot.call} {depth} />
  </span>
{:else if slot.call}
  <SlotChip {controller} {slot} />
{:else}
  <button
    class="hole plain"
    data-testid="slot"
    data-slot-type={slot.type}
    onclick={() => act(controller.editor, () => controller.editSlot(slot))}
  >
    {#if name}<span class="name">{name}</span>{/if}
    <span class="value">{slot.text}</span>
  </button>
{/if}

<style>
  .hole {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    max-width: 100%;
    border-radius: calc(var(--size-tap) / 2);
  }

  .plain {
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    text-align: left;
  }

  .name {
    color: var(--color-muted);
  }

  .value {
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
  }
</style>

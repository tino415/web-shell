<script lang="ts">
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
{:else}
  <SlotChip {controller} {slot} />
{/if}

<style>
  .hole {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 5px;
    min-width: 0;
    max-width: 100%;
  }

  .name {
    font-size: 0.8125rem;
  }
</style>

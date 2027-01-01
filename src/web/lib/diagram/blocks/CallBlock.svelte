<script lang="ts">
  import { act } from "../act";
  import { spanKey, type Slot, type Step } from "../diagram";
  import type { DiagramController } from "../diagram-controller.svelte";
  import { edgeColor } from "./edges";
  import SlotHole from "./SlotHole.svelte";

  let {
    controller,
    slot,
    call,
    depth,
  }: { controller: DiagramController; slot: Slot; call: Step; depth: number } = $props();
</script>

<span
  class="call"
  style:--edge={edgeColor(call.type)}
  data-testid="slot-call"
  data-call={call.head}
>
  <button
    class="title"
    data-testid="call-title"
    onclick={() => act(controller.editor, () => controller.editSlot(slot))}
  >
    {call.title}
  </button>
  {#each call.slots as inner (spanKey(inner))}
    <SlotHole {controller} slot={inner} depth={depth + 1} />
  {/each}
</span>

<style>
  .call {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    max-width: 100%;
    padding: 0 var(--space-1);
    border: 1px solid var(--color-border);
    border-left: var(--space-1) solid var(--edge);
    border-radius: var(--radius);
    background: var(--color-bg);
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
</style>

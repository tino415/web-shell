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
  style:--edge={edgeColor(call.type, true)}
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
    column-gap: 5px;
    min-width: 0;
    max-width: 100%;
    margin-block: 3px;
    padding: 0 7px;
    border-radius: 9px;
    background: var(--edge);
    box-shadow: var(--block-edge);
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
</style>

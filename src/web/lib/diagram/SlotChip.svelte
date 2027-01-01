<script lang="ts">
  import { act } from "./act";
  import { spanKey, type Slot } from "./diagram";
  import type { DiagramController } from "./diagram-controller.svelte";

  let { controller, slot }: { controller: DiagramController; slot: Slot } = $props();

  const name = $derived(slot.parameter?.name ?? slot.label);
  const opened = $derived(Boolean(controller.opened[spanKey(slot)]));
</script>

<span class="slot-group">
  <button
    class="slot"
    data-testid="slot"
    data-slot-type={slot.type}
    onclick={() => act(controller.editor, () => controller.editSlot(slot))}
  >
    {#if name}<span class="name">{name}</span>{/if}
    <span class="value">{slot.text}</span>
  </button>
  {#if slot.call}
    <button
      class="open"
      data-testid="slot-open"
      onclick={() => act(controller.editor, () => controller.toggleOpen(slot))}
    >
      {opened ? "Close" : "Open"}
    </button>
  {/if}
</span>

<style>
  .slot-group {
    display: inline-flex;
    gap: var(--space-1);
    max-width: 100%;
  }

  button {
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
  }

  .slot {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    text-align: left;
  }

  .name {
    color: var(--color-muted);
  }

  .value {
    font-family: var(--font-mono);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .open {
    color: var(--color-accent);
  }
</style>

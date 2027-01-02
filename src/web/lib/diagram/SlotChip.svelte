<script lang="ts">
  import { act } from "./act";
  import { spanKey, type Slot } from "./diagram";
  import type { DiagramController } from "./diagram-controller.svelte";

  let { controller, slot }: { controller: DiagramController; slot: Slot } = $props();

  const name = $derived(slot.parameter?.name ?? slot.label);
  const opened = $derived(Boolean(controller.opened[spanKey(slot)]));
</script>

<span class={["slot-group", { nested: slot.call }]}>
  <button
    class="slot"
    data-testid="slot"
    data-slot-type={slot.type}
    onclick={() => act(controller.editor, () => controller.editSlot(slot))}
  >
    <span class="drawn" data-testid="slot-drawn">
      {#if name}<span class="name">{name}</span>{/if}
      <span class="value">{slot.text}</span>
    </span>
  </button>
  {#if slot.call}
    <button
      class="open"
      data-testid="slot-open"
      onclick={() => act(controller.editor, () => controller.toggleOpen(slot))}
    >
      <span class="drawn">{opened ? "Close" : "Open"}</span>
    </button>
  {/if}
</span>

<style>
  .slot-group {
    --zone: var(--field-zone, var(--size-tap));
    display: inline-flex;
    gap: var(--space-1);
    min-width: 0;
    max-width: 100%;
    margin-block: var(--field-margin, calc((var(--size-field) - var(--zone)) / 2));
  }

  button {
    display: inline-flex;
    align-items: center;
    min-height: var(--zone);
    min-width: var(--size-tap);
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
  }

  .drawn {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 0;
    min-height: var(--size-field);
    padding: 0 var(--space-2);
    border-radius: var(--field-radius, 6px);
    font-size: 0.875rem;
  }

  .slot .drawn {
    background: var(--field-fill, var(--color-raised));
    color: var(--field-text, var(--color-text));
  }

  .nested .slot .drawn {
    background: var(--color-diagram-nested-soft);
    color: var(--color-diagram-nested-soft-text);
  }

  .name {
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .nested .name {
    color: inherit;
  }

  .value {
    overflow: hidden;
    font-family: var(--font-mono);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .open .drawn {
    border: 1px solid currentColor;
    color: var(--field-open, var(--color-accent));
  }
</style>

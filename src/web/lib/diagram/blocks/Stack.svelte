<script lang="ts">
  import { act } from "../act";
  import { spanKey, type Body } from "../diagram";
  import type { DiagramController } from "../diagram-controller.svelte";
  import Block from "./Block.svelte";

  let { controller, body }: { controller: DiagramController; body: Body } = $props();

  const canAdd = $derived(body.limit === undefined || body.steps.length < body.limit);

  function addAtEnd(): void {
    void act(controller.editor, () => controller.addStepAt(body, body.steps.length));
  }
</script>

<div class="stack">
  {#each body.steps as step (spanKey(step))}
    <Block {controller} {step} />
  {/each}
  {#if canAdd}
    <button class="add" data-testid="add-step" aria-label="Add step" onclick={addAtEnd}>
      + step
    </button>
  {/if}
</div>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }

  .add {
    align-self: flex-start;
    min-height: var(--field-zone);
    min-width: var(--size-tap);
    padding: 0 var(--space-2);
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.8125rem;
  }
</style>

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
    <button class="add" data-testid="add-step" onclick={addAtEnd}>Add step</button>
  {/if}
</div>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .add {
    align-self: flex-start;
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    margin-top: var(--space-1);
    padding: 0 var(--space-3);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-muted);
    font: inherit;
  }
</style>

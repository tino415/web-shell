<script lang="ts">
  import { act } from "./act";
  import { spanKey, type Body } from "./diagram";
  import type { DiagramController } from "./diagram-controller.svelte";
  import StepCard from "./StepCard.svelte";
  import { canAddTo } from "./tree/tree-rows";

  let { controller, body }: { controller: DiagramController; body: Body } = $props();

  function addAtTheEnd(): void {
    void act(controller.editor, () => controller.addStepAt(body, body.steps.length));
  }
</script>

<div class="steps">
  {#each body.steps as step (spanKey(step))}
    <StepCard {controller} {step} />
  {/each}
  {#if canAddTo(body)}
    <button class="add" data-testid="add-step" onclick={addAtTheEnd}>Add step</button>
  {/if}
</div>

<style>
  .steps {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    border-left: 2px solid var(--color-border);
    padding-left: var(--space-2);
  }

  .add {
    align-self: flex-start;
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-muted);
    font: inherit;
  }
</style>

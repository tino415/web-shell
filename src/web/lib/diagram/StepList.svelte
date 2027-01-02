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
    <span class="wire"></span>
    <StepCard {controller} {step} />
  {/each}
  {#if canAddTo(body)}
    <button class="add" data-testid="add-step" aria-label="Add step" onclick={addAtTheEnd}>
      + step
    </button>
  {/if}
</div>

<style>
  .steps {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .wire {
    align-self: center;
    width: 2px;
    height: var(--space-2);
    background: var(--color-border);
  }

  .add {
    align-self: center;
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    margin-bottom: calc(-1 * var(--space-2));
    padding: 0 var(--space-3);
    border: none;
    background: transparent;
    color: var(--color-accent);
    font: inherit;
    font-size: 0.8125rem;
  }
</style>

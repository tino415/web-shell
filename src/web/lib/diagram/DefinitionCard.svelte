<script lang="ts">
  import DefinitionHead from "./DefinitionHead.svelte";
  import type { Definition } from "./diagram";
  import type { DiagramController } from "./diagram-controller.svelte";
  import StepList from "./StepList.svelte";

  let { controller, definition }: { controller: DiagramController; definition: Definition } =
    $props();
</script>

<section
  class={["definition", { selected: controller.isSelected(definition) }]}
  data-testid="definition"
  data-definition={definition.name.text}
>
  <DefinitionHead {controller} {definition} />
  <StepList {controller} body={definition.body} />
</section>

<style>
  .definition {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
  }

  .definition.selected {
    border-color: var(--color-accent);
  }
</style>

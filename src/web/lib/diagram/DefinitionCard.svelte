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
  <div class="head"><DefinitionHead {controller} {definition} /></div>
  <StepList {controller} body={definition.body} />
</section>

<style>
  .definition {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .head {
    --head-muted: var(--color-diagram-head-muted);
    --head-key: var(--color-diagram-head-key);
    padding: 7px 10px;
    border-radius: var(--radius);
    background: var(--color-diagram-head);
    color: var(--color-diagram-head-text);
  }

  .head :global(:focus-visible) {
    outline-color: var(--color-diagram-head-text);
  }

  .definition.selected .head {
    box-shadow:
      0 0 0 2px var(--color-bg),
      0 0 0 4px var(--color-accent);
  }
</style>

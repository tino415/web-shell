<script lang="ts">
  import type { Definition } from "../diagram";
  import DefinitionHead from "../DefinitionHead.svelte";
  import type { DiagramController } from "../diagram-controller.svelte";
  import Stack from "./Stack.svelte";

  let { controller, definition }: { controller: DiagramController; definition: Definition } =
    $props();
</script>

<section
  class={["definition", { selected: controller.isSelected(definition) }]}
  data-testid="definition"
  data-definition={definition.name.text}
>
  <div class="hat"><DefinitionHead {controller} {definition} /></div>
  <Stack {controller} body={definition.body} />
</section>

<style>
  .definition {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
    padding: 7px;
    border-radius: 12px;
    background: var(--color-diagram-definition);
    color: var(--color-diagram-on-fill);
  }

  .definition :global(:focus-visible) {
    outline-color: var(--color-diagram-on-fill);
  }

  .definition.selected {
    box-shadow: var(--block-ring);
  }

  .hat {
    --head-muted: currentColor;
    --head-key: currentColor;
    padding: 0 var(--space-1) var(--space-1);
  }
</style>

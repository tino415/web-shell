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
    min-width: 0;
  }

  .hat {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-top: var(--space-1) solid var(--color-accent);
    border-radius: var(--space-4) var(--space-4) 0 0;
    background: var(--color-surface);
  }

  .definition.selected .hat {
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
  }
</style>

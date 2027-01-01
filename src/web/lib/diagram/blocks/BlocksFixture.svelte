<script lang="ts">
  import type { DiagramController } from "../diagram-controller.svelte";
  import BlocksItems from "./BlocksItems.svelte";

  let { controller }: { controller: DiagramController } = $props();
</script>

<BlocksItems {controller} items={controller.projection.diagram.items} />

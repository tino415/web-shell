<script lang="ts">
  import { spanKey, spanOf, type DiagramItem } from "../diagram";
  import type { DiagramController } from "../diagram-controller.svelte";
  import UnreadableCard from "../UnreadableCard.svelte";
  import Block from "./Block.svelte";
  import HatBlock from "./HatBlock.svelte";

  let { controller, items }: { controller: DiagramController; items: DiagramItem[] } = $props();
</script>

<div class="blocks" data-testid="blocks-items">
  {#each items as item (spanKey(spanOf(item)))}
    {#if item.type === "definition"}
      <HatBlock {controller} definition={item.definition} />
    {:else if item.type === "step"}
      <Block {controller} step={item.step} />
    {:else}
      <UnreadableCard {controller} part={item.part} />
    {/if}
  {/each}
</div>

<style>
  .blocks {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
</style>

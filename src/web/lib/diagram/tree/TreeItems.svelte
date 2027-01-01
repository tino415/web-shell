<script lang="ts">
  import type { DiagramItem } from "../diagram";
  import type { DiagramController } from "../diagram-controller.svelte";
  import UnreadableCard from "../UnreadableCard.svelte";
  import TreeLine from "./TreeLine.svelte";
  import { treeRows } from "./tree-rows";

  let { controller, items }: { controller: DiagramController; items: DiagramItem[] } = $props();

  const rows = $derived(
    treeRows(items, controller.folded, (definition) => controller.isOnTheKeyRow(definition)),
  );
</script>

<div class="tree" data-testid="tree-items">
  {#each rows as row (row.key)}
    {#if row.kind === "unreadable"}
      <UnreadableCard {controller} part={row.part} />
    {:else}
      <TreeLine {controller} {row} />
    {/if}
  {/each}
</div>

<style>
  .tree {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }
</style>

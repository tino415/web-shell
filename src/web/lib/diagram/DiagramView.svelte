<script lang="ts">
  import { untrack } from "svelte";
  import type { Buffer, Editor } from "../kernel/contract";
  import ActionBar from "./ActionBar.svelte";
  import BlocksItems from "./blocks/BlocksItems.svelte";
  import DefinitionCard from "./DefinitionCard.svelte";
  import { act } from "./act";
  import { spanKey, spanOf } from "./diagram";
  import { diagramController } from "./diagram-controller.svelte";
  import FileStatusLine from "./FileStatusLine.svelte";
  import StepCard from "./StepCard.svelte";
  import TreeItems from "./tree/TreeItems.svelte";
  import UnreadableCard from "./UnreadableCard.svelte";

  let { editor, buffer }: { editor: Editor; buffer: Buffer } = $props();

  const controller = $derived(diagramController(editor, buffer));
  untrack(() => controller.refresh());

  const items = $derived(controller.projection.diagram.items);
  const status = $derived(controller.fileStatus);
  const example = $derived(controller.example);
  let root: HTMLDivElement | undefined = $state();

  export function focus(): void {
    root?.focus({ preventScroll: true });
  }

  $effect(() => {
    const current = controller;
    return editor.lisp.onDefinitionsChanged(() => current.refresh());
  });

  $effect(() => {
    void controller.style;
    if (controller.selected === undefined) return;
    const selected = root?.querySelector<HTMLElement>('[aria-pressed="true"]');
    selected?.scrollIntoView?.({ block: "nearest" });
  });
</script>

<div class="view" data-buttons-take-enter>
  <div
    class="diagram"
    bind:this={root}
    tabindex="-1"
    data-testid="diagram"
    data-style={controller.style}
  >
    {#if items.length === 0}
      <p class="hint">No commands yet. Start with Add.</p>
      {#if example}
        <button
          type="button"
          class="example"
          data-testid="start-from-example"
          onclick={() => act(editor, () => controller.startFrom(example.text))}
        >
          {example.button}
        </button>
      {/if}
    {:else if controller.style === "blocks"}
      <BlocksItems {controller} {items} />
    {:else if controller.style === "tree"}
      <TreeItems {controller} {items} />
    {:else}
      {#each items as item (spanKey(spanOf(item)))}
        {#if item.type === "definition"}
          <DefinitionCard {controller} definition={item.definition} />
        {:else if item.type === "step"}
          <div class="loose"><StepCard {controller} step={item.step} /></div>
        {:else}
          <UnreadableCard {controller} part={item.part} />
        {/if}
      {/each}
    {/if}
  </div>
  {#if status}
    <FileStatusLine {controller} {status} />
  {/if}
  <ActionBar {controller} />
</div>

<style>
  .view {
    display: flex;
    flex-direction: column;
    min-block-size: 0;
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-ui);
  }

  .diagram {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--space-3);
    min-block-size: 0;
    padding: var(--space-3);
    overflow-y: auto;
    scroll-padding-block: 5rem;
    overscroll-behavior-y: contain;
    outline: none;
  }

  .diagram > :global(*),
  .diagram :global(.slot-group > .open) {
    flex: none;
  }

  @media (width < 720px) {
    .diagram::before {
      content: "";
      flex: 1 1 0;
      margin-block-end: calc(var(--space-3) * -1);
    }
  }

  .hint {
    margin: 0;
    color: var(--color-muted);
  }

  .example {
    align-self: flex-start;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-muted);
    font: inherit;
  }

  .loose {
    border-left: 2px solid var(--color-border);
    padding-left: var(--space-2);
  }
</style>

<script lang="ts">
  import { act } from "./act";
  import { shownNameOf } from "../lisp/shown-name";
  import { describeDefinition } from "./definitions";
  import type { Definition } from "./diagram";
  import type { DiagramController } from "./diagram-controller.svelte";

  let { controller, definition }: { controller: DiagramController; definition: Definition } =
    $props();

  const editor = $derived(controller.editor);
  const title = $derived(shownNameOf(describeDefinition(definition)));
  const keys = $derived(controller.keysOf(definition));
</script>

<div class="definition-head">
  <div class="top">
    <h2>
      <button
        class="heading"
        data-testid="definition-heading"
        aria-pressed={controller.isSelected(definition)}
        onclick={() => act(editor, () => controller.toggleSelected(definition))}
      >
        <span>{title}</span>
        <span class="kind">{definition.head}</span>
      </button>
    </h2>
    {#if controller.isOnTheKeyRow(definition)}
      <span class="key" data-testid="on-key-row">On the key row</span>
    {/if}
    {#if keys}
      <span class="key bound" data-testid="definition-keys">{keys}</span>
    {/if}
  </div>
  {#if definition.doc}
    <p class="doc">{definition.doc.text}</p>
  {/if}
  {#if definition.parameters.length > 0}
    <div class="parameters">
      {#each definition.parameters as parameter (parameter.start)}
        <button
          class="parameter"
          data-testid="parameter"
          aria-label={`Remove parameter ${parameter.name}`}
          onclick={() => act(editor, () => controller.removeParameter(definition, parameter))}
        >
          <span class="drawn">
            <span>{parameter.name}</span>
            {#if parameter.kind}<span class="kind">{parameter.kind}</span>{/if}
            <span aria-hidden="true">✕</span>
          </span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .definition-head {
    --zone-reach: calc((var(--size-tap) - var(--size-field)) / 2);
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--space-3);
  }

  h2 {
    flex: 1 1 auto;
    min-width: 0;
    margin: 0;
    font-size: 1rem;
  }

  button {
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    max-width: 100%;
    margin-block: calc(-1 * var(--zone-reach));
    padding: var(--zone-reach) 0;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    overflow-wrap: anywhere;
  }

  .heading {
    display: flex;
    flex-wrap: wrap;
    align-content: center;
    align-items: baseline;
    column-gap: var(--space-2);
    width: 100%;
    text-align: left;
  }

  .kind,
  .doc {
    color: var(--head-muted);
    font-size: 0.8125rem;
  }

  .kind {
    font-family: var(--font-mono);
    font-weight: normal;
  }

  .key {
    color: var(--head-key);
    font-size: 0.8125rem;
  }

  .bound {
    font-family: var(--font-mono);
  }

  .doc {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .parameters {
    display: flex;
    flex-wrap: wrap;
    gap: calc(2 * var(--zone-reach)) 6px;
    margin-top: var(--zone-reach);
  }

  .top + .parameters {
    margin-top: calc(2 * var(--zone-reach));
  }

  .parameter {
    display: inline-flex;
    align-items: center;
  }

  .drawn {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-1);
    min-height: var(--size-field);
    padding: 0 var(--space-2);
    border-radius: 6px;
    background: color-mix(in srgb, currentColor 16%, transparent);
    font-family: var(--font-mono);
    font-size: 0.875rem;
  }
</style>

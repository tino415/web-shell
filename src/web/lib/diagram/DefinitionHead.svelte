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
</script>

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
  <span class="on-key-row" data-testid="on-key-row">On the key row</span>
{/if}
{#if definition.doc}
  <p class="doc">{definition.doc.text}</p>
{/if}
{#if definition.parameters.length > 0}
  <div class="parameters">
    {#each definition.parameters as parameter (parameter.start)}
      <button
        class="chip"
        data-testid="parameter"
        aria-label={`Remove parameter ${parameter.name}`}
        onclick={() => act(editor, () => controller.removeParameter(definition, parameter))}
      >
        <span>{parameter.name}</span>
        {#if parameter.kind}<span class="muted">{parameter.kind}</span>{/if}
        <span aria-hidden="true">✕</span>
      </button>
    {/each}
  </div>
{/if}

<style>
  h2 {
    margin: 0;
    font-size: 1.1rem;
  }

  button {
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    max-width: 100%;
    color: var(--color-text);
    font: inherit;
    overflow-wrap: anywhere;
  }

  .heading {
    display: flex;
    flex-direction: column;
    justify-content: center;
    width: 100%;
    padding: 0;
    border: none;
    background: transparent;
    text-align: left;
  }

  .kind,
  .muted,
  .doc {
    color: var(--color-muted);
  }

  .kind {
    font-family: var(--font-mono);
    font-size: 0.8rem;
    font-weight: normal;
  }

  .on-key-row {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    min-block-size: 1.75rem;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-accent);
    border-radius: 999px;
    color: var(--color-accent);
    font-size: 0.8125rem;
  }

  .doc {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .parameters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .chip {
    display: inline-flex;
    gap: var(--space-1);
    align-items: center;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    font-family: var(--font-mono);
  }
</style>

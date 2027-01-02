<script lang="ts">
  import { act } from "../act";
  import type { DiagramController } from "../diagram-controller.svelte";
  import { indentStyle } from "./indent";
  import type { LineRow } from "./tree-rows";

  let { controller, row }: { controller: DiagramController; row: LineRow } = $props();

  const editor = $derived(controller.editor);
  const selected = $derived(
    (row.kind === "step" && controller.isSelected(row.step)) ||
      (row.kind === "definition" && controller.isSelected(row.definition)),
  );
  const testId = $derived(
    {
      definition: "definition",
      step: "step",
      slot: "slot-row",
      raw: "raw-row",
      "on-key-row": "on-key-row",
      doc: undefined,
      parameter: undefined,
      section: undefined,
      add: undefined,
    }[row.kind],
  );

  function tapText(tapped: LineRow): void {
    switch (tapped.kind) {
      case "step":
        return void act(editor, () => controller.toggleSelected(tapped.step));
      case "definition":
        return void act(editor, () => controller.toggleSelected(tapped.definition));
      case "doc":
        return void act(editor, () => controller.editDoc(tapped.definition));
      case "parameter":
        return void act(editor, () =>
          controller.removeParameter(tapped.definition, tapped.parameter),
        );
      case "slot":
        return void act(editor, () => controller.editSlot(tapped.slot));
      case "add":
        return void act(editor, () => controller.addStepAt(tapped.body, tapped.body.steps.length));
    }
  }

  function toggleFold(tapped: LineRow): void {
    const { fold } = tapped;
    if (fold) void act(editor, () => controller.toggleFold(fold.key));
  }
</script>

<div
  class={["row", row.kind, { selected }]}
  style={indentStyle(row.depth)}
  data-testid={testId}
  data-depth={row.depth}
  data-step={row.kind === "step" ? row.step.head : undefined}
  data-definition={row.kind === "definition" ? row.definition.name.text : undefined}
>
  {#if row.fold}
    <button
      class="marker"
      data-testid="fold"
      aria-label={row.fold.folded ? "Unfold" : "Fold"}
      aria-expanded={!row.fold.folded}
      onclick={() => toggleFold(row)}
    >
      {row.fold.folded ? "▸" : "▾"}
    </button>
  {:else}
    <span class="marker" aria-hidden="true">{row.kind === "add" ? "+" : "•"}</span>
  {/if}
  {#if row.kind === "definition"}
    <button
      class="text"
      data-testid="definition-heading"
      aria-pressed={selected}
      onclick={() => tapText(row)}
    >
      <span>
        <span class="muted">{row.definition.head}</span>
        <strong>{row.definition.name.text}</strong>
        {#if row.definition.button}
          <span class="muted">{JSON.stringify(row.definition.button.text)}</span>
        {/if}
      </span>
    </button>
  {:else if row.kind === "doc"}
    <button class="text muted" data-testid="doc" onclick={() => tapText(row)}>
      {row.text}
    </button>
  {:else if row.kind === "parameter"}
    <button
      class="text"
      data-testid="parameter"
      aria-label={`Remove parameter ${row.parameter.name}`}
      onclick={() => tapText(row)}
    >
      <span>{row.text} <span aria-hidden="true">✕</span></span>
    </button>
  {:else if row.kind === "step"}
    <button class="text title" aria-pressed={selected} onclick={() => tapText(row)}>
      {row.text}
    </button>
  {:else if row.kind === "slot"}
    <button class="text" data-slot-type={row.slot.type} onclick={() => tapText(row)}>
      {row.text}
    </button>
  {:else if row.kind === "section"}
    <span class="text muted">{row.text}</span>
  {:else if row.kind === "on-key-row" || row.kind === "raw"}
    <span class="text">{row.text}</span>
  {:else}
    <button class="text add" data-testid="add-step" onclick={() => tapText(row)}>
      {row.text}
    </button>
  {/if}
</div>

<style>
  .row {
    display: flex;
    align-items: flex-start;
    gap: var(--space-1);
    min-width: 0;
    min-height: var(--size-tap);
    padding-left: calc(var(--space-3) * var(--depth));
    border-radius: var(--radius);
    font-family: var(--font-mono);
  }

  .row.selected {
    background: var(--color-surface);
    outline: 1px solid var(--color-accent);
  }

  button {
    min-height: var(--size-tap);
    min-width: var(--size-tap);
    padding: 0 var(--space-2);
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    font: inherit;
  }

  .marker {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--size-tap);
    min-height: var(--size-tap);
    padding: 0;
    color: var(--color-muted);
  }

  .text {
    flex: 1;
    min-width: 0;
    min-height: var(--size-tap);
    display: flex;
    align-items: center;
    padding: var(--space-1) var(--space-2);
    text-align: left;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  span.text {
    display: block;
    align-self: center;
    min-height: 0;
  }

  .title {
    font-weight: 600;
  }

  .muted {
    color: var(--color-muted);
  }

  .add {
    color: var(--color-muted);
  }
</style>

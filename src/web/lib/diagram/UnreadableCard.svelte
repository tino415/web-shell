<script lang="ts">
  import { act } from "./act";
  import type { UnreadableText } from "./diagram";
  import type { DiagramController } from "./diagram-controller.svelte";

  let { controller, part }: { controller: DiagramController; part: UnreadableText } = $props();

  const selected = $derived(controller.isSelected(part));
</script>

<div class={["unreadable", { selected }]} role="alert" data-testid="parse-error">
  <button
    data-testid="unreadable"
    aria-pressed={selected}
    onclick={() => act(controller.editor, () => controller.toggleSelected(part))}
  >
    <span>This part does not read: {part.message}</span>
    <span class="line">Line {part.line}</span>
    <code data-testid="unreadable-text">{part.text}</code>
  </button>
</div>

<style>
  .unreadable {
    min-width: 0;
    border: 1px solid var(--color-fail);
    border-radius: var(--radius);
    background: var(--color-surface);
  }

  .unreadable.selected {
    box-shadow: 0 0 0 2px var(--color-accent);
  }

  button {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
    min-height: var(--size-tap);
    padding: var(--space-3);
    border: none;
    background: transparent;
    color: var(--color-text);
    font: inherit;
    text-align: left;
  }

  .line {
    color: var(--color-muted);
  }

  code {
    max-width: 100%;
    font-family: var(--font-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>

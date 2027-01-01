<script lang="ts">
  import type { Editor, TouchButton } from "../kernel/contract";
  import type { StickyModifiers } from "../kernel/keys";
  import { keepFocus } from "./keep-focus";

  interface Props {
    editor: Editor;
  }

  let { editor }: Props = $props();

  const stickyButtons: { label: string; modifier: keyof StickyModifiers }[] = [
    { label: "Ctrl", modifier: "control" },
    { label: "Alt", modifier: "meta" },
  ];

  function identity(button: TouchButton) {
    return "command" in button.entry
      ? { "data-command": button.entry.command }
      : { "data-key": button.entry.key };
  }
</script>

<div class="key-row" data-testid="key-row" role="toolbar" aria-label="Keys">
  {#each stickyButtons as sticky (sticky.modifier)}
    <button
      type="button"
      class="key sticky"
      data-key={sticky.label}
      aria-pressed={editor.keys.sticky[sticky.modifier]}
      onpointerdown={keepFocus}
      onclick={() => editor.keys.toggleSticky(sticky.modifier)}
    >
      {sticky.label}
    </button>
  {/each}
  {#each editor.touchRow as button, index (index)}
    <button
      type="button"
      class="key"
      {...identity(button)}
      onpointerdown={keepFocus}
      onclick={() => editor.pressTouchButton(button)}
    >
      <span class="label">{button.label}</span>
      {#if button.keys !== "" && button.keys !== button.label}
        <span class="keys">{button.keys}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .key-row {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-1) calc(var(--space-1) + env(safe-area-inset-right))
      calc(var(--space-1) + var(--inset-of-the-last-row, env(safe-area-inset-bottom)))
      calc(var(--space-1) + env(safe-area-inset-left));
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    background: var(--color-surface);
    border-block-start: 1px solid var(--color-border);
  }

  .key {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-inline-size: var(--size-tap);
    min-block-size: var(--size-tap);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    font-size: 0.875rem;
    line-height: 1.1;
    cursor: pointer;
    touch-action: manipulation;
    user-select: none;
  }

  .sticky[aria-pressed="true"] {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }

  .keys {
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
  }
</style>

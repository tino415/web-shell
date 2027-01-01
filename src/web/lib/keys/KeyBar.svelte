<script lang="ts">
  import type { BlockFocus } from "./block-focus.svelte";
  import { ctrlC, ctrlD, type BarKey } from "./key-sequences";

  interface Props {
    focus: BlockFocus;
    applicationCursor(): boolean;
    onSend(data: string): void;
    onDone(): void;
  }

  let { focus, applicationCursor, onSend, onDone }: Props = $props();

  const firstRow: { key: BarKey; label: string; name: string }[] = [
    { key: "Escape", label: "Esc", name: "Esc" },
    { key: "Tab", label: "Tab", name: "Tab" },
  ];

  const secondRow: { key: BarKey; label: string; name: string }[] = [
    { key: "ArrowLeft", label: "←", name: "Left" },
    { key: "ArrowUp", label: "↑", name: "Up" },
    { key: "ArrowDown", label: "↓", name: "Down" },
    { key: "ArrowRight", label: "→", name: "Right" },
    { key: "Enter", label: "⏎", name: "Enter" },
    { key: "Home", label: "Home", name: "Home" },
    { key: "End", label: "End", name: "End" },
    { key: "PageUp", label: "PgUp", name: "Page up" },
    { key: "PageDown", label: "PgDn", name: "Page down" },
  ];

  function press(key: BarKey) {
    onSend(focus.key(key, applicationCursor()));
  }

  function keepTerminalFocus(event: PointerEvent) {
    event.preventDefault();
  }
</script>

<div class="bar" role="toolbar" aria-label="Keys">
  <div class="row">
    {#each firstRow as { key, label, name } (key)}
      <button
        type="button"
        aria-label={name}
        onpointerdown={keepTerminalFocus}
        onclick={() => press(key)}
      >
        {label}
      </button>
    {/each}
    <button
      type="button"
      class="modifier"
      aria-label="Ctrl"
      aria-pressed={focus.ctrl}
      onpointerdown={keepTerminalFocus}
      onclick={() => focus.toggleModifier("ctrl")}
    >
      Ctrl
    </button>
    <button
      type="button"
      class="modifier"
      aria-label="Alt"
      aria-pressed={focus.alt}
      onpointerdown={keepTerminalFocus}
      onclick={() => focus.toggleModifier("alt")}
    >
      Alt
    </button>
    <button
      type="button"
      aria-label="Ctrl-C"
      onpointerdown={keepTerminalFocus}
      onclick={() => onSend(ctrlC)}
    >
      ^C
    </button>
    <button type="button" class="done" aria-label="Back to the command line" onclick={onDone}>
      <span aria-hidden="true">⌨</span> Back
    </button>
  </div>
  <div class="row">
    <button
      type="button"
      aria-label="Ctrl-D"
      onpointerdown={keepTerminalFocus}
      onclick={() => onSend(ctrlD)}
    >
      ^D
    </button>
    {#each secondRow as { key, label, name } (key)}
      <button
        type="button"
        aria-label={name}
        onpointerdown={keepTerminalFocus}
        onclick={() => press(key)}
      >
        {label}
      </button>
    {/each}
  </div>
</div>

<style>
  .bar {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-1) calc(var(--space-1) + env(safe-area-inset-right))
      calc(var(--space-1) + var(--inset-of-the-last-row, env(safe-area-inset-bottom)))
      calc(var(--space-1) + env(safe-area-inset-left));
    background: var(--color-surface);
    border-block-start: 1px solid var(--color-border);
  }

  .row {
    display: grid;
    grid-auto-columns: minmax(var(--size-tap), 1fr);
    grid-auto-flow: column;
    gap: var(--space-1);
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }

  button {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-1);
    border: 1px solid var(--color-border);
    border-radius: calc(var(--radius) - 4px);
    background: var(--color-raised);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    touch-action: manipulation;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  button:active {
    background: var(--color-border);
  }

  .modifier[aria-pressed="true"] {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
  }

  .done {
    grid-column: span 2;
    white-space: nowrap;
    font-family: var(--font-ui);
    color: var(--color-accent);
  }
</style>

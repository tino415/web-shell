<script lang="ts" module>
  export interface BlockAction {
    label: string;
    run(): void;
  }
</script>

<script lang="ts">
  let { actions, line }: { actions: BlockAction[]; line: string } = $props();

  let open = $state(false);
  let root: HTMLDivElement;
  const menuId = $props.id();

  function choose(action: BlockAction) {
    open = false;
    action.run();
  }

  function closeOnOutsidePointer(event: PointerEvent) {
    if (open && !root.contains(event.target as Node)) open = false;
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (open && event.key === "Escape") open = false;
  }
</script>

<svelte:window onpointerdown={closeOnOutsidePointer} onkeydown={closeOnEscape} />

<div class="actions" bind:this={root}>
  <button
    type="button"
    class="toggle"
    aria-label="Block actions"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls={menuId}
    onclick={() => (open = !open)}
  >
    <span aria-hidden="true">⋯</span>
  </button>
  {#if open}
    <div class="menu" id={menuId} role="menu" aria-label="Actions for {line}">
      {#each actions as action (action.label)}
        <button type="button" role="menuitem" onclick={() => choose(action)}>{action.label}</button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .actions {
    position: relative;
  }

  .toggle {
    inline-size: var(--size-tap);
    block-size: var(--size-tap);
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-muted);
    font-size: 1.25rem;
    cursor: pointer;
  }

  .toggle:hover,
  .toggle[aria-expanded="true"] {
    background: var(--color-raised);
    color: var(--color-text);
  }

  .menu {
    position: absolute;
    inset-inline-end: 0;
    inset-block-start: calc(100% + var(--space-1));
    z-index: 5;
    display: flex;
    flex-direction: column;
    min-inline-size: 13rem;
    padding: var(--space-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.3);
  }

  .menu button {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 0;
    border-radius: calc(var(--radius) - 4px);
    background: transparent;
    color: var(--color-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .menu button:hover,
  .menu button:focus-visible {
    background: var(--color-surface);
  }
</style>

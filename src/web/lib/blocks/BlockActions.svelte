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
  let toggle: HTMLButtonElement;
  const menuId = $props.id();

  const gapPx = 4;

  export function focusToggle() {
    toggle.focus({ preventScroll: true });
  }

  function keepInView(menu: HTMLElement) {
    const place = () => placeBesideToggle(menu);
    place();
    addEventListener("scroll", place, { capture: true, passive: true });
    addEventListener("resize", place);
    return () => {
      removeEventListener("scroll", place, { capture: true });
      removeEventListener("resize", place);
    };
  }

  function placeBesideToggle(menu: HTMLElement) {
    const toggle = root.getBoundingClientRect();
    const visible = visibleBounds();
    const roomBelow = visible.bottom - toggle.bottom - 2 * gapPx;
    const roomAbove = toggle.top - visible.top - 2 * gapPx;
    const below = menu.scrollHeight <= roomBelow || roomBelow >= roomAbove;
    menu.style.insetInlineEnd = `${document.documentElement.clientWidth - toggle.right}px`;
    menu.style.insetBlockStart = below ? `${toggle.bottom + gapPx}px` : "auto";
    menu.style.insetBlockEnd = below ? "auto" : `${innerHeight - toggle.top + gapPx}px`;
    menu.style.maxBlockSize = `${below ? roomBelow : roomAbove}px`;
  }

  function visibleBounds(): { top: number; bottom: number } {
    const viewport = window.visualViewport;
    if (!viewport) return { top: 0, bottom: innerHeight };
    return { top: viewport.offsetTop, bottom: viewport.offsetTop + viewport.height };
  }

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
    bind:this={toggle}
    aria-label="Block actions"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls={menuId}
    onclick={() => (open = !open)}
  >
    <span aria-hidden="true">⋯</span>
  </button>
  {#if open}
    <div class="menu" id={menuId} role="menu" aria-label="Actions for {line}" {@attach keepInView}>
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
    position: fixed;
    z-index: 40;
    display: flex;
    flex-direction: column;
    min-inline-size: min(13rem, calc(100vw - 2 * var(--space-2)));
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.3);
  }

  .menu button {
    flex: none;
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

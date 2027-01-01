<script lang="ts">
  import { crumbsOf } from "./crumbs";
  import type { FileExplorerState } from "./file-explorer.svelte";
  import FileName from "./FileName.svelte";

  interface Props {
    explorer: FileExplorerState;
    home: string | undefined;
    isOnScreen: boolean;
  }

  let { explorer, home, isOnScreen }: Props = $props();

  let list: HTMLOListElement;

  const crumbs = $derived(crumbsOf(explorer.path, home));

  $effect(() => {
    if (isOnScreen && crumbs.length > 0) list.scrollLeft = list.scrollWidth;
  });
</script>

<button
  type="button"
  class="up"
  aria-label="Up one folder"
  disabled={explorer.path === "/"}
  onclick={() => explorer.up()}
>
  ↑
</button>
<ol class="crumbs" bind:this={list}>
  {#each crumbs as crumb, index (crumb.path)}
    <li class={{ root: crumb.path === "/" }}>
      <button
        type="button"
        class="crumb"
        aria-current={index === crumbs.length - 1 ? "true" : undefined}
        onclick={() => explorer.show(crumb.path)}
      >
        <FileName name={crumb.label} />
      </button>
    </li>
  {/each}
</ol>

<style>
  button {
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:disabled {
    cursor: default;
  }

  .up {
    flex: none;
    inline-size: var(--size-tap);
    block-size: var(--size-tap);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .up:disabled {
    color: var(--color-muted);
    opacity: 0.5;
  }

  .crumbs {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    overflow-x: auto;
    list-style: none;
    scrollbar-width: none;
  }

  .crumbs li {
    display: flex;
    flex: none;
    align-items: center;
  }

  .crumbs li + li::before {
    content: "/";
    color: var(--color-muted);
    font-family: var(--font-mono);
  }

  .crumbs li.root + li::before {
    content: none;
  }

  .crumb {
    min-block-size: var(--size-tap);
    min-inline-size: 32px;
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius);
    background: none;
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.875rem;
    white-space: nowrap;
  }

  .crumb:focus-visible {
    outline-offset: -2px;
  }

  .crumb[aria-current="true"] {
    color: var(--color-text);
    font-weight: 600;
  }
</style>

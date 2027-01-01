<script lang="ts">
  import type { EntryKind } from "../../../shared/files";
  import EntryIcon from "./EntryIcon.svelte";
  import FileName from "./FileName.svelte";

  interface Props {
    kind: EntryKind;
    name: string;
    meta: string;
    label?: string;
    isBusy?: boolean;
    isSetAside?: boolean;
    onclick(): void;
  }

  let { kind, name, meta, label, isBusy, isSetAside, onclick }: Props = $props();
</script>

<button
  type="button"
  class="entry"
  data-kind={kind}
  aria-busy={isBusy}
  aria-label={label}
  aria-disabled={isSetAside || undefined}
  {onclick}
>
  <span class="icon"><EntryIcon {kind} /></span>
  <span class="names">
    <span class="name"><FileName {name} /></span>
    <span class="meta">{meta}</span>
  </span>
  {#if kind === "directory"}
    <span class="chevron" aria-hidden="true">›</span>
  {/if}
</button>

<style>
  .entry {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--space-3);
    min-inline-size: 0;
    min-block-size: 52px;
    padding: var(--space-1) var(--space-3);
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .entry:focus-visible {
    outline-offset: -2px;
  }

  .entry[aria-busy="true"] {
    opacity: 0.5;
    transition: opacity 0.2s 0.3s;
  }

  .entry:active {
    background: var(--color-raised);
  }

  @media (hover: hover) {
    .entry:hover {
      background: var(--color-raised);
    }
  }

  .icon {
    display: inline-flex;
    flex: none;
    color: var(--color-muted);
  }

  .entry[data-kind="directory"] .icon {
    color: var(--color-kind-directory);
  }

  .names {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-inline-size: 0;
  }

  .name {
    color: var(--color-kind-file);
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    overflow-wrap: anywhere;
  }

  .entry[data-kind="directory"] .name {
    color: var(--color-kind-directory);
  }

  .meta {
    color: var(--color-muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .chevron {
    flex: none;
    color: var(--color-muted);
  }
</style>

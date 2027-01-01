<script lang="ts">
  import { onMount } from "svelte";
  import { fileReadLimit } from "../../../shared/file-read-limit";
  import type { BrowsedEntry, UnreadReason } from "../../../shared/files";
  import { formatSize, metaOf } from "./entry-format";
  import FileName from "./FileName.svelte";
  import type { FileViewerState } from "./file-viewer.svelte";
  import { notConnected } from "./not-connected";

  interface Props {
    viewer: FileViewerState;
    file: BrowsedEntry;
    added: boolean;
    onAdd: (() => void) | undefined;
    onBack(): void;
    onClose(): void;
  }

  let { viewer, file, added, onAdd, onBack, onClose }: Props = $props();

  const whyUnread: Record<UnreadReason, string> = {
    notConnected,
    missing: "This file is no longer there.",
    notAFile: "This is not a regular file.",
    denied: "No permission to read this file.",
    notText: "This is not a text file.",
  };

  let box: HTMLDivElement;

  const content = $derived(viewer.content);
  const place = $derived(viewer.place);

  onMount(() => box.focus());

  $effect(() => {
    void viewer.path;
    box.scrollTo?.(0, 0);
  });

  function shownPart(size: number | null): string {
    const shown = formatSize(fileReadLimit);
    const whole = size !== null && size > fileReadLimit ? formatSize(size) : shown;
    return whole === shown ? `The first ${shown}.` : `The first ${shown} of ${whole}.`;
  }
</script>

<section class="viewer" aria-label="File">
  <div class="head">
    <button type="button" class="back" aria-label="Back to the folder" onclick={onBack}>‹</button>
    <div class="title">
      <h2><FileName name={file.name} /></h2>
      <span class="meta">{place.number} of {place.of} · {metaOf(file, Date.now())}</span>
    </div>
    <button
      type="button"
      class="toggle"
      aria-pressed={viewer.wraps}
      onclick={() => (viewer.wraps = !viewer.wraps)}
    >
      Wrap
    </button>
    <button type="button" class="close" aria-label="Close files" onclick={onClose}>✕</button>
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    bind:this={box}
    class={["content", { unwrapped: !viewer.wraps }]}
    role="region"
    aria-label="Text of the file"
    tabindex="0"
  >
    {#if content.shows === "loading"}
      {#if content.slow}
        <p class="notice">Still asking the machine…</p>
      {/if}
    {:else if content.shows === "failed"}
      <p class="notice">
        <span>Could not read this file.</span>
        <button type="button" onclick={() => viewer.retry()}>Try again</button>
      </p>
    {:else if content.shows === "unread"}
      <p class="notice">{whyUnread[content.reason]}</p>
    {:else if content.text === "" && !content.truncated}
      <p class="notice">This file is empty.</p>
    {:else}
      <pre>{content.text}</pre>
      {#if content.truncated}
        <p class="notice">{shownPart(file.size)}</p>
      {/if}
    {/if}
  </div>
  <div class="foot">
    <button
      type="button"
      class="step"
      aria-label="Previous file"
      disabled={place.number <= 1}
      onclick={() => viewer.step(-1)}
    >
      ‹
    </button>
    {#if onAdd}
      <button type="button" class="add" disabled={added} onclick={onAdd}>
        {added ? "✓ Added" : "Add path"}
      </button>
    {/if}
    <button
      type="button"
      class="step"
      aria-label="Next file"
      disabled={place.number === place.of}
      onclick={() => viewer.step(1)}
    >
      ›
    </button>
  </div>
</section>

<style>
  .viewer {
    display: flex;
    flex-direction: column;
    min-block-size: 0;
    min-inline-size: 0;
    background: var(--color-surface);
  }

  button {
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:disabled {
    cursor: default;
  }

  .head {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-1) var(--space-1);
  }

  .back,
  .close {
    flex: none;
    min-inline-size: var(--size-tap);
    min-block-size: var(--size-tap);
    border: 0;
    background: none;
  }

  .back {
    font-size: 1.5rem;
    line-height: 1;
  }

  .title {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-inline-size: 0;
  }

  h2 {
    max-block-size: 25cqb;
    margin: 0;
    overflow-y: auto;
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    overflow-wrap: anywhere;
  }

  .meta {
    color: var(--color-muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .toggle {
    flex: none;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: none;
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .toggle[aria-pressed="true"] {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 14%, var(--color-surface));
    color: var(--color-text);
  }

  .content {
    flex: 1 1 auto;
    min-block-size: 0;
    overflow: auto;
    overscroll-behavior: contain;
    border-block-start: 1px solid var(--color-border);
    background: var(--color-bg);
  }

  .content:focus-visible {
    outline-offset: -2px;
  }

  pre {
    margin: 0;
    padding: var(--space-3);
    font-family: var(--font-mono);
    font-size: var(--terminal-font-size);
    line-height: 1.45;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    tab-size: 4;
  }

  .unwrapped pre {
    inline-size: max-content;
    white-space: pre;
  }

  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-4) var(--space-3);
    color: var(--color-muted);
    font-size: 0.875em;
  }

  .notice button {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
  }

  .foot {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3) var(--space-3);
    border-block-start: 1px solid var(--color-border);
  }

  .step,
  .add {
    min-block-size: var(--size-tap);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .step {
    flex: none;
    inline-size: 64px;
    font-size: 1.25rem;
  }

  .step:disabled {
    color: var(--color-muted);
    opacity: 0.5;
  }

  .add {
    flex: 1 1 0;
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
    font-weight: 600;
  }

  .add:disabled {
    border-color: var(--color-border);
    background: var(--color-raised);
    color: var(--color-ok);
  }

  @media (width < 720px) {
    .content {
      border-block-start: 0;
    }

    .head {
      order: 1;
      padding-block-start: var(--space-1);
      border-block-start: 1px solid var(--color-border);
    }

    .foot {
      order: 2;
    }
  }
</style>

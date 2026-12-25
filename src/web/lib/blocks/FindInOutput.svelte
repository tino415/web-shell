<script lang="ts">
  import { onMount } from "svelte";
  import { findInOutput, searchable, type FoundText } from "../output/find-in-output";
  import type { RenderedOutput } from "../output/rendered-output";

  interface Props {
    output: RenderedOutput;
    query: string;
    onPick(text: FoundText): void;
    onClose(): void;
  }

  let { output, query = $bindable(), onPick, onClose }: Props = $props();

  const drawnAtMost = 200;
  let dialog: HTMLDialogElement;
  let search: HTMLInputElement;
  let pressedOutside = false;

  const searched = $derived(searchable(output));
  const found = $derived(findInOutput(searched, query, drawnAtMost));
  const everyLine = $derived(counted(output.lines.length));
  const count = $derived(query === "" ? everyLine : `${found.total} of ${everyLine}`);

  onMount(() => {
    dialog.showModal();
    search.focus();
    search.select();
  });

  function pickFirst(event: SubmitEvent) {
    event.preventDefault();
    const line = found.lines[0];
    if (line) onPick(line.first);
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    onClose();
  }

  function rememberPress(event: PointerEvent) {
    pressedOutside = event.target === dialog;
  }

  function closeOnBackdrop(event: MouseEvent) {
    if (pressedOutside && event.target === dialog) onClose();
  }

  function counted(lines: number): string {
    return lines === 1 ? "1 line" : `${lines} lines`;
  }
</script>

<dialog
  bind:this={dialog}
  class="find"
  aria-label="Find in the output"
  onclose={onClose}
  onpointerdown={rememberPress}
  onclick={closeOnBackdrop}
>
  <div class="sheet">
    <div class="head">
      <h2>Find in the output</h2>
      <button type="button" class="close" aria-label="Close find" onclick={onClose}>✕</button>
    </div>
    <p class="count" role="status">{count}</p>
    <ol class="lines" aria-label="Matching lines">
      {#each found.lines as line (line.first.line)}
        <li>
          <button type="button" class="line" onclick={() => onPick(line.first)}>
            <span class="number" aria-hidden="true">{line.first.line + 1}</span>
            <span class="text">
              {#each line.pieces as piece, at (at)}<span
                  class={{ hit: piece.found }}
                  style={piece.found ? undefined : piece.style || undefined}
                >
                  {piece.text}
                </span>{/each}
            </span>
          </button>
        </li>
      {/each}
    </ol>
    {#if found.total > found.lines.length}
      <p class="more">Only the first {drawnAtMost} are drawn. Type more to narrow it.</p>
    {/if}
    <form class="ask" onsubmit={pickFirst}>
      <input
        bind:this={search}
        bind:value={query}
        class="search"
        type="search"
        aria-label="Text to find"
        placeholder="Text to find"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        enterkeyhint="search"
        onkeydown={closeOnEscape}
      />
    </form>
  </div>
</dialog>

<style>
  .find[open] {
    inset-block: var(--viewport-top, 0px) auto;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    block-size: var(--viewport-height, 100dvh);
    container-type: size;
    margin: 0 auto;
    padding: 0;
    inline-size: min(100%, 44rem);
    max-inline-size: none;
    max-block-size: none;
    border: 0;
    background: none;
    color: var(--color-text);
  }

  .find::backdrop {
    background: rgb(0 0 0 / 0.45);
  }

  .sheet {
    position: relative;
    display: flex;
    flex-direction: column;
    max-block-size: 85%;
    padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    border: 1px solid var(--color-border);
    border-block-end: 0;
    border-radius: var(--radius) var(--radius) 0 0;
    background: var(--color-surface);
    overflow: hidden;
  }

  button {
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-1) 0 var(--space-3);
  }

  h2 {
    flex: 1 1 auto;
    margin: 0;
    font-size: 1em;
  }

  .close {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    border: 0;
    background: none;
  }

  .count,
  .more {
    flex: none;
    margin: 0;
    padding: 0 var(--space-3) var(--space-2);
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .more {
    padding-block-start: var(--space-2);
  }

  .lines {
    flex: 1 1 auto;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    list-style: none;
    background: var(--color-bg);
  }

  .line {
    display: grid;
    grid-template-columns: minmax(4ch, auto) minmax(0, 1fr);
    align-content: center;
    align-items: baseline;
    gap: var(--space-2);
    inline-size: 100%;
    min-block-size: var(--size-tap);
    padding: var(--space-1) var(--space-3);
    border: 0;
    border-block-end: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
    background: none;
    font-family: var(--font-mono);
    font-size: var(--terminal-font-size);
    text-align: start;
  }

  .line:focus-visible {
    outline-offset: -2px;
  }

  .number {
    color: var(--color-muted);
    text-align: end;
  }

  .text {
    color: var(--terminal-fg);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .hit {
    background: color-mix(in srgb, var(--color-warn) 40%, transparent);
  }

  .ask {
    flex: none;
    padding: var(--space-2) var(--space-3) var(--space-3);
  }

  .search {
    box-sizing: border-box;
    inline-size: 100%;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
  }

  @container (max-height: 16rem) {
    .sheet {
      max-block-size: 100%;
    }

    .head {
      position: absolute;
      inset-block-start: 0;
      inset-inline-end: 0;
      padding: 0;
    }

    h2 {
      display: none;
    }

    .count {
      padding-block: var(--space-3);
      padding-inline-end: var(--size-tap);
    }
  }
</style>

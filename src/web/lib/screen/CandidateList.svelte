<script lang="ts">
  import type { Candidate } from "../kernel/contract";
  import { keepFocus } from "./keep-focus";

  interface Props {
    candidates: readonly Candidate[];
    marked: number;
    list?: HTMLElement;
    onPick(candidate: Candidate): void;
  }

  let { candidates, marked, list = $bindable(), onPick }: Props = $props();
</script>

<ul class="candidates" bind:this={list} role="listbox" aria-label="Candidates">
  {#each candidates as candidate, index (index)}
    <li
      class="candidate"
      role="option"
      aria-selected={index === marked}
      onpointerdown={keepFocus}
      onclick={() => onPick(candidate)}
      onkeydown={() => undefined}
    >
      <span class="value">{candidate.label ?? candidate.value}</span>
      {#if candidate.detail}
        <span class="detail">{candidate.detail}</span>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .candidates {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column-reverse;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }

  .candidate {
    display: flex;
    flex: none;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    min-block-size: var(--size-tap);
    padding: var(--space-2) var(--space-3);
    border-block-end: 1px solid var(--color-border);
    cursor: pointer;
  }

  .candidate[aria-selected="true"] {
    background: var(--color-raised);
    box-shadow: inset 3px 0 0 var(--color-accent);
  }

  .value {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .value:not(:last-child) {
    flex: none;
    max-inline-size: 75%;
  }

  .detail {
    flex: 0 1 auto;
    color: var(--color-muted);
    font-size: 0.8125rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>

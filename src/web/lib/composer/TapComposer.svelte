<script lang="ts">
  import { tick } from "svelte";
  import { shortPath } from "../../../shared/short-path";
  import CandidatePanel from "./CandidatePanel.svelte";
  import ChipActions from "./ChipActions.svelte";
  import ChipLine from "./ChipLine.svelte";
  import type { ComposerState } from "./composer-state.svelte";
  import ModeSwitch from "./ModeSwitch.svelte";
  import OperatorBar from "./OperatorBar.svelte";
  import RunButton from "./RunButton.svelte";

  let { composer, cwd, home }: { composer: ComposerState; cwd: string; home: string | undefined } =
    $props();
  const foldedLineId = $props.id();
  const lineIsEmpty = $derived(composer.line.trim() === "");
  const lineOnOneRow = $derived(composer.line.replaceAll("\n", "↵"));
  let foldButton = $state<HTMLButtonElement>();
  let unfoldButton = $state<HTMLButtonElement>();

  async function fold() {
    composer.folded = true;
    await tick();
    unfoldButton?.focus();
  }

  async function unfold() {
    composer.folded = false;
    await tick();
    foldButton?.focus();
  }
</script>

{#if composer.folded}
  <div class="folded">
    <button
      type="button"
      class="unfold"
      aria-label="Write a command"
      aria-describedby={lineIsEmpty ? undefined : foldedLineId}
      bind:this={unfoldButton}
      onclick={unfold}
    >
      {#if lineIsEmpty}
        <span class="folded-line empty">Tap to write a command</span>
      {:else}
        <span class="folded-line" id={foldedLineId}>{lineOnOneRow}</span>
      {/if}
      <span class="chevron" aria-hidden="true">▴</span>
    </button>
    <div class="run-slot"><RunButton {composer} /></div>
  </div>
{/if}
<div class="tap" hidden={composer.folded}>
  <div class="line-area">
    <p class="cwd" title={cwd}>{shortPath(cwd, home, 40)}</p>
    <ChipLine {composer} />
  </div>
  {#if composer.selectedChip !== null}
    {#key composer.selectedChip.token.start}
      <ChipActions {composer} chip={composer.selectedChip} />
    {/key}
  {:else}
    <CandidatePanel {composer} onHide={fold} />
  {/if}
  <OperatorBar {composer} />
  <div class="actions">
    <ModeSwitch {composer} />
    <button type="button" class="action" onclick={() => composer.openHistory()}>History</button>
    <button
      type="button"
      class="action"
      aria-label="Hide the suggestions"
      title="Hide the suggestions"
      bind:this={foldButton}
      onclick={fold}
    >
      <span aria-hidden="true">▾</span>
    </button>
    <RunButton {composer} />
  </div>
</div>

<style>
  .tap {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    min-block-size: 0;
  }

  .tap[hidden] {
    display: none;
  }

  .line-area {
    flex: 0 1 auto;
    padding: var(--space-2) var(--space-3) var(--space-1);
    min-block-size: calc(var(--size-tap) + var(--space-3));
    max-block-size: 30dvh;
    overflow-y: auto;
  }

  .cwd {
    margin: 0 0 var(--space-1);
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.75em;
    overflow-wrap: anywhere;
  }

  .actions {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
  }

  .action {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .folded {
    position: relative;
    display: flex;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
  }

  .unfold {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--space-2);
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    text-align: start;
  }

  .folded-line {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    font-family: var(--font-mono);
    white-space: pre;
    text-overflow: ellipsis;
  }

  .folded-line.empty {
    color: var(--color-muted);
    font-family: var(--font-ui);
  }

  .chevron {
    flex: none;
    color: var(--color-muted);
  }

  .run-slot {
    display: flex;
    flex: none;
  }
</style>

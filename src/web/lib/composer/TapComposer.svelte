<script lang="ts">
  import { shortPath } from "../paths/short-path";
  import CandidatePanel from "./CandidatePanel.svelte";
  import ChipActions from "./ChipActions.svelte";
  import ChipLine from "./ChipLine.svelte";
  import type { ComposerState } from "./composer-state.svelte";
  import ModeSwitch from "./ModeSwitch.svelte";
  import OperatorBar from "./OperatorBar.svelte";
  import RunButton from "./RunButton.svelte";

  let { composer, cwd, home }: { composer: ComposerState; cwd: string; home: string | undefined } =
    $props();
</script>

<div class="tap">
  <div class="line-area">
    <p class="cwd" title={cwd}>{shortPath(cwd, home, 40)}</p>
    <ChipLine {composer} />
  </div>
  {#if composer.selectedChip !== null}
    {#key composer.selectedChip.token.start}
      <ChipActions {composer} chip={composer.selectedChip} />
    {/key}
  {:else}
    <CandidatePanel {composer} />
  {/if}
  <OperatorBar {composer} />
  <div class="actions">
    <ModeSwitch {composer} />
    <button type="button" class="action" onclick={() => composer.openHistory()}>History</button>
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
</style>

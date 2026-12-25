<script lang="ts">
  import CandidateGroups from "./CandidateGroups.svelte";
  import { chipRoleNames, isWordLike, type Chip } from "./chips";
  import type { ComposerState } from "./composer-state.svelte";
  import PanelNotice from "./PanelNotice.svelte";
  import { focusOnMount } from "./prompt";

  let { composer, chip }: { composer: ComposerState; chip: Chip } = $props();

  let draft = $state<string | null>(null);

  $effect(() => composer.whileEditing(settle));

  function settle() {
    if (draft === null || draft.trim() === "" || draft === chip.token.text) return;
    composer.editSelectedChip(draft);
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (draft !== null) composer.editSelectedChip(draft);
  }

  function cancelOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape") draft = null;
  }
</script>

<div class="panel" role="region" aria-label="{chip.token.text}, {chipRoleNames[chip.role]}">
  <div class="head">
    {#if draft !== null}
      <form class="edit" aria-label="Edit {chip.token.text}" onsubmit={save}>
        <input
          class="field"
          type="text"
          aria-label="New text"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          enterkeyhint="done"
          bind:value={draft}
          onkeydown={cancelOnEscape}
          {@attach focusOnMount}
        />
        <button type="submit" class="primary">Save</button>
        <button type="button" onclick={() => (draft = null)}>Cancel</button>
      </form>
    {:else}
      <span class="name" data-role={chip.role}>{chip.token.text}</span>
      <div class="buttons">
        <button type="button" onclick={() => (draft = chip.token.text)}>Edit</button>
        <button type="button" onclick={() => composer.deleteSelectedChip()}>Delete</button>
        <button type="button" onclick={() => composer.insertAfterSelectedChip()}>Add after</button>
        <button type="button" class="primary" onclick={() => composer.deselectChip()}>Done</button>
      </div>
    {/if}
  </div>
  <div class="scroll">
    {#if isWordLike(chip.role)}
      <h3 class="title">Instead of {chip.token.text}</h3>
      <CandidateGroups
        groups={composer.alternativeGroups}
        current={chip.token.text}
        onChoose={(candidate) => composer.swapSelectedChip(candidate.insertText, candidate.kind)}
        onToggle={(kind) => composer.toggleGroup(kind)}
        onMore={(kind) => composer.showAllOf(kind)}
      />
      <PanelNotice
        status={composer.alternatives.status}
        offered={composer.alternativeCandidates === null
          ? null
          : { candidates: composer.alternativeCandidates }}
        onRetry={() => composer.retryAlternatives()}
      />
    {:else}
      <h3 class="title">Instead of {chip.token.text}</h3>
      <ul class="operators">
        {#each composer.alternativeOperators as operator (operator)}
          <li>
            <button
              type="button"
              class="operator"
              onclick={() => composer.swapSelectedChip(operator)}
            >
              {operator}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

<style>
  .panel {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    block-size: clamp(12rem, 46dvh, 36rem);
    min-block-size: calc(2 * var(--size-tap) + 3 * var(--space-2));
    overflow: hidden;
    border-block: 1px solid var(--color-border);
    background: var(--color-bg);
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-block-end: 1px solid var(--color-border);
  }

  .name {
    flex: 1 1 6rem;
    min-inline-size: 0;
    font-family: var(--font-mono);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .buttons,
  .edit {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .edit {
    flex: 1 1 auto;
  }

  .head button,
  .operator {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .head .primary {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
  }

  .field {
    flex: 1 1 10rem;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    box-sizing: border-box;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
  }

  .scroll {
    flex: 1 1 auto;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-block-end: var(--space-3);
  }

  .title {
    margin: 0;
    padding: var(--space-2) var(--space-3) 0;
    color: var(--color-muted);
    font-size: 0.75em;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .operators {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-2) var(--space-3);
    list-style: none;
  }

  .operator {
    font-family: var(--font-mono);
    font-weight: 700;
    color: var(--color-accent);
  }
</style>

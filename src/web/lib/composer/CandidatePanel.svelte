<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import SwipeKeys from "../swipe/SwipeKeys.svelte";
  import CandidateGroups from "./CandidateGroups.svelte";
  import type { ComposerState } from "./composer-state.svelte";
  import LiteralWord from "./LiteralWord.svelte";
  import PanelNotice from "./PanelNotice.svelte";
  import { deletesFiles } from "./deletes-files";
  import ReadyLines from "./ReadyLines.svelte";

  let { composer, onHide }: { composer: ComposerState; onHide: () => void } = $props();

  const tallEnoughForKeys = new MediaQuery("(min-height: 560px)");
  const showsKeys = $derived(
    tallEnoughForKeys.current && composer.panelBody === "keys" && !composer.literalOpen,
  );

  let list = $state<HTMLElement>();
  $effect(() => startAtTheTop(composer.filterText));

  function startAtTheTop(_forFilter: string) {
    if (list) list.scrollTop = 0;
  }

  function filter(event: Event & { currentTarget: HTMLInputElement }) {
    composer.typeInFilter(event.currentTarget.value);
    event.currentTarget.value = composer.filterText;
  }

  function acceptOnEnter(event: KeyboardEvent) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    composer.acceptWordBeingBuilt();
  }
</script>

<div class="panel" role="region" aria-label="Suggestions" data-body={showsKeys ? "keys" : "list"}>
  <div class="head">
    {#if composer.literalOpen}
      <LiteralWord {composer} />
    {:else}
      <input
        class="filter"
        type="text"
        aria-label="Filter or type a word"
        placeholder="Filter or type a word"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        enterkeyhint="next"
        inputmode={showsKeys ? "none" : undefined}
        value={composer.filterText}
        oninput={filter}
        onkeydown={acceptOnEnter}
      />
      <button type="button" class="literal" onclick={() => composer.openLiteral()}>
        <span aria-hidden="true">“…”</span> Text
      </button>
      {#if tallEnoughForKeys.current}
        <button
          type="button"
          class="body-switch"
          aria-pressed={composer.panelBody === "keys"}
          aria-label={composer.panelBody === "keys" ? "Show the list" : "Show the swipe keys"}
          onclick={() => composer.showInThePanel(composer.panelBody === "keys" ? "list" : "keys")}
        >
          <span aria-hidden="true">〰</span> Swipe
        </button>
      {/if}
    {/if}
  </div>
  <div class="progress" data-status={composer.completions.status} aria-hidden="true"></div>
  {#if showsKeys}
    <SwipeKeys {composer} {onHide} />
  {:else}
    <div class="scroll" bind:this={list}>
      {#if composer.line === "" && composer.savedLines.length > 0}
        <ReadyLines {composer} title="Saved" lines={composer.savedLines} />
      {/if}
      {#if composer.line === "" && composer.recent.length > 0}
        <ReadyLines
          {composer}
          title="Recent"
          lines={composer.recent}
          runsAtOnce={(line) => !deletesFiles(line)}
        />
      {/if}
      <CandidateGroups
        groups={composer.groups}
        onChoose={(candidate) => composer.choose(candidate)}
        onToggle={(kind) => composer.toggleGroup(kind)}
        onMore={(kind) => composer.showAllOf(kind)}
      />
      {#if composer.cutShort}
        <p class="cut-short">The machine has more. Type in the filter to find the rest.</p>
      {/if}
      <PanelNotice
        status={composer.completions.status}
        offered={composer.offer}
        onRetry={() => composer.retry()}
      />
    </div>
  {/if}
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

  .panel[data-body="keys"] {
    flex: none;
    block-size: auto;
  }

  .head {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
  }

  .filter {
    flex: 1 1 auto;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    box-sizing: border-box;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
  }

  .literal,
  .body-switch {
    flex: none;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .body-switch[aria-pressed="true"] {
    border-color: var(--color-accent);
    color: var(--color-accent);
  }

  .progress {
    block-size: 2px;
    background: transparent;
  }

  .progress[data-status="waiting"],
  .progress[data-status="slow"] {
    background: linear-gradient(90deg, transparent, var(--color-accent), transparent) 0 0 / 40% 100%
      no-repeat;
    animation: sweep 1s linear infinite;
    animation-delay: 150ms;
    opacity: 0;
    animation-fill-mode: both;
  }

  @keyframes sweep {
    from {
      background-position: -40% 0;
      opacity: 1;
    }
    to {
      background-position: 140% 0;
      opacity: 1;
    }
  }

  .cut-short {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    color: var(--color-muted);
    font-size: 0.875em;
  }

  .scroll {
    flex: 1 1 auto;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-block-end: var(--space-3);
  }
</style>

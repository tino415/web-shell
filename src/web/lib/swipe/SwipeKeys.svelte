<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { Candidate } from "../../../shared/completion";
  import { otherWordsAfterASwipe, type ComposerState } from "../composer/composer-state.svelte";
  import PanelNotice from "../composer/PanelNotice.svelte";
  import type { Key, Layout, Point } from "./key-layout";
  import SwipeBoard from "./SwipeBoard.svelte";
  import { wordsSwiped } from "./swipe-match";

  interface Swipe {
    trail: readonly Point[];
    layout: Layout;
  }

  interface MissedLift {
    line: string;
    because: "nothing fits" | "no answer";
  }

  let { composer, onHide }: { composer: ComposerState; onHide: () => void } = $props();

  const wordsInTheRow = 12;

  let swipe = $state.raw<Swipe | null>(null);
  let cancels = $state(false);
  let missedLift = $state.raw<MissedLift | null>(null);
  let wordsRow = $state<HTMLElement>();
  let touchesSoFar = 0;

  const underTheFinger = $derived(
    swipe === null ? [] : bestWords(swipe, composer.swipeable).slice(0, 1 + otherWordsAfterASwipe),
  );
  const offered = $derived(composer.groups.flatMap((group) => group.shown).slice(0, wordsInTheRow));

  $effect(() => {
    const preview = cancels ? null : (underTheFinger[0] ?? null);
    untrack(() => (composer.swipePreview = preview));
  });

  const unanswered = $derived(composer.disabled || composer.completions.status === "failed");
  const missed = $derived(missedLift?.line === composer.line ? missedLift.because : undefined);

  $effect(() => startAtTheLeft(composer.line));

  onDestroy(() => (composer.swipePreview = null));

  function startAtTheLeft(_forLine: string) {
    if (wordsRow) wordsRow.scrollLeft = 0;
  }

  function fingerDown() {
    touchesSoFar++;
    missedLift = null;
  }

  function fingerMoved(trail: readonly Point[] | null, layout: Layout) {
    cancels = trail === null;
    if (trail !== null) swipe = { trail, layout };
  }

  function onSwiped(trail: readonly Point[], layout: Layout) {
    letGo();
    void addWordOf({ trail, layout });
  }

  function onCancelled() {
    letGo();
    composer.swiped = null;
  }

  function letGo() {
    swipe = null;
    cancels = false;
  }

  async function addWordOf(swipe: Swipe) {
    const touchThatSwiped = touchesSoFar;
    const outcome = await composer.addSwiped((words) => bestWords(swipe, words));
    const touchedSince = touchesSoFar !== touchThatSwiped;
    if (outcome === "added" || touchedSince) return;
    if (unanswered) missedLift = { line: composer.line, because: "no answer" };
    else if (outcome === "nothing fits") missedLift = { line: composer.line, because: outcome };
  }

  function bestWords({ trail, layout }: Swipe, words: readonly Candidate[]): Candidate[] {
    return wordsSwiped(trail, words, layout).map(({ word }) => word);
  }

  function onTapped(key: Key) {
    if (key.kind === "hide") onHide();
    else if (key.kind === "erase") composer.eraseOnKeys();
    else composer.typeOnKeys(key.kind === "space" ? " " : key.text);
  }

  function colourOf({ kind }: Candidate): string {
    return `var(--color-kind-${kind})`;
  }

  function identityOf({ kind, insertText }: Candidate): string {
    return `${kind} ${insertText}`;
  }
</script>

{#snippet wordButton(word: Candidate, onTap: (word: Candidate) => void)}
  <button
    type="button"
    class="word"
    style:--kind-color={colourOf(word)}
    onclick={() => onTap(word)}
  >
    {word.label}
  </button>
{/snippet}

<div class="swipe-keys">
  <div class="words" bind:this={wordsRow}>
    {#if cancels}
      <span class="says">Lift to cancel: the line stays as it is</span>
    {:else if swipe !== null}
      {#each underTheFinger as word, index (identityOf(word))}
        <span class={["word", { first: index === 0 }]} style:--kind-color={colourOf(word)}>
          {word.label}
        </span>
      {:else}
        <span class="says">No offered word fits yet</span>
      {/each}
    {:else if missed === "no answer" && unanswered}
      <PanelNotice status="failed" offered={null} onRetry={() => composer.retry()} />
    {:else if missed === "nothing fits"}
      <span class="says">
        {composer.everyPickableCutShort
          ? "No offered word fits that swipe. The machine has more: tap the first letters"
          : "No offered word fits that swipe"}
      </span>
    {:else if composer.swiped !== null}
      {#if composer.swiped.others.length > 0}
        <span class="says">or</span>
        {#each composer.swiped.others as word (identityOf(word))}
          {@render wordButton(word, (other) => composer.takeInstead(other))}
        {/each}
      {:else}
        <span class="says">⌫ takes the word back</span>
      {/if}
    {:else if offered.length > 0}
      {#each offered as word (identityOf(word))}
        {@render wordButton(word, (chosen) => composer.choose(chosen))}
      {/each}
    {:else if composer.completions.status !== "ready"}
      <PanelNotice
        status={composer.completions.status}
        offered={null}
        onRetry={() => composer.retry()}
      />
    {:else if composer.wordBeingBuilt !== ""}
      <span class="says">Nothing offered starts like this: space ends the word</span>
    {:else}
      <span class="says">Nothing is offered here: type a word, or use Text</span>
    {/if}
  </div>
  <SwipeBoard
    onFingerDown={fingerDown}
    onFingerMoved={fingerMoved}
    {onSwiped}
    {onTapped}
    {onCancelled}
  />
</div>

<style>
  .swipe-keys {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
  }

  .words {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: calc(var(--size-tap) + var(--space-2));
    padding: 0 var(--space-3) var(--space-2);
    border-block-end: 1px solid var(--color-border);
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }

  .words > :global(.notice) {
    padding: 0;
  }

  .word {
    display: inline-flex;
    flex: none;
    align-items: center;
    box-sizing: border-box;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--kind-color);
    font-family: var(--font-mono);
    white-space: nowrap;
  }

  .word.first {
    border-color: var(--color-accent);
    box-shadow: inset 0 -3px 0 var(--color-accent);
  }

  .says {
    color: var(--color-muted);
    font-size: 0.8125em;
  }
</style>

<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { Candidate } from "../../../shared/completion";
  import { otherWordsAfterASwipe, type ComposerState } from "../composer/composer-state.svelte";
  import PanelNotice from "../composer/PanelNotice.svelte";
  import {
    keyAt,
    keyHeight,
    keyRows,
    keysLaidOut,
    lettersLaidOut,
    type Key,
    type Layout,
    type Point,
  } from "./key-layout";
  import { isASwipe, wordsSwiped } from "./swipe-match";

  interface Touch {
    pointer: number;
    key: Key;
    layout: Layout;
    points: readonly Point[];
    swipes: boolean;
    cancels: boolean;
  }

  interface MissedLift {
    line: string;
    because: "nothing fits" | "no answer";
  }

  let { composer, onHide }: { composer: ComposerState; onHide: () => void } = $props();

  const wordsInTheRow = 12;
  const liftAboveTheKeysCancels = 60;
  const msBetweenLooksAtTheTrail = 80;
  const pointsOfTheTrailShown = 120;

  let width = $state(0);
  let touch = $state.raw<Touch | null>(null);
  let lookedAt = $state.raw<Touch | null>(null);
  let missedLift = $state.raw<MissedLift | null>(null);
  let wordsRow = $state<HTMLElement>();
  let nextLook: ReturnType<typeof setTimeout> | undefined;
  let touchesSoFar = 0;

  const layout = $derived(lettersLaidOut(width));
  const keys = $derived(width === 0 ? [] : keysLaidOut(layout));
  const pressed = $derived(touch?.swipes ? undefined : touch?.key);
  const trail = $derived(touch?.swipes ? touch.points.slice(-pointsOfTheTrailShown) : []);
  const tip = $derived(trail.at(-1));
  const cancels = $derived(touch?.cancels ?? false);
  const underTheFinger = $derived(
    lookedAt === null
      ? []
      : bestWords(lookedAt, composer.swipeable).slice(0, 1 + otherWordsAfterASwipe),
  );
  const offered = $derived(composer.groups.flatMap((group) => group.shown).slice(0, wordsInTheRow));

  $effect(() => {
    const preview = cancels ? null : (underTheFinger[0] ?? null);
    untrack(() => (composer.swipePreview = preview));
  });

  const unanswered = $derived(composer.disabled || composer.completions.status === "failed");
  const missed = $derived(missedLift?.line === composer.line ? missedLift.because : undefined);

  $effect(() => startAtTheLeft(composer.line));

  $effect(() => {
    const areHidden = width === 0;
    if (areHidden) untrack(letGo);
  });

  onDestroy(() => {
    letGo();
    composer.swipePreview = null;
  });

  function startAtTheLeft(_forLine: string) {
    if (wordsRow) wordsRow.scrollLeft = 0;
  }

  function fingerDown(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (touch !== null || event.button !== 0) return;
    const at = pointOn(event);
    const key = keyAt(at, keys);
    if (key === undefined) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    touchesSoFar++;
    missedLift = null;
    const pointer = event.pointerId;
    touch = { pointer, key, layout, points: [at], swipes: false, cancels: false };
  }

  function fingerMoved(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (touch?.pointer !== event.pointerId) return;
    touch = movedTo(pointOn(event), touch);
    if (touch.swipes) lookAtTheTrail();
  }

  function fingerLifted(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (touch?.pointer !== event.pointerId) return;
    const at = pointOn(event);
    const lifted = movedTo(at, touch);
    letGo();
    if (lifted.cancels) composer.swiped = null;
    else if (lifted.swipes) void addWordOf(lifted);
    else if (keyAt(at, keys) === lifted.key) tapped(lifted.key);
  }

  function fingerTakenAway(event: PointerEvent) {
    if (touch?.pointer !== event.pointerId) return;
    if (touch.swipes) composer.swiped = null;
    letGo();
  }

  function keepTheTapFromWhatLiesBeneath(event: TouchEvent) {
    event.preventDefault();
  }

  function movedTo(at: Point, before: Touch): Touch {
    const points = [...before.points, at];
    const swipes =
      before.swipes || (before.key.kind === "letter" && isASwipe(points, before.layout));
    return { ...before, points, swipes, cancels: swipes && at.y < -liftAboveTheKeysCancels };
  }

  function lookAtTheTrail() {
    if (nextLook !== undefined || touch === null || touch === lookedAt) return;
    lookedAt = touch;
    nextLook = setTimeout(() => {
      nextLook = undefined;
      lookAtTheTrail();
    }, msBetweenLooksAtTheTrail);
  }

  function letGo() {
    clearTimeout(nextLook);
    nextLook = undefined;
    lookedAt = null;
    touch = null;
  }

  async function addWordOf(swipe: Touch) {
    const touchThatSwiped = touchesSoFar;
    const outcome = await composer.addSwiped((words) => bestWords(swipe, words));
    const touchedSince = touchesSoFar !== touchThatSwiped;
    if (outcome === "added" || touchedSince) return;
    if (unanswered) missedLift = { line: composer.line, because: "no answer" };
    else if (outcome === "nothing fits") missedLift = { line: composer.line, because: outcome };
  }

  function bestWords({ points, layout }: Touch, words: readonly Candidate[]): Candidate[] {
    return wordsSwiped(points, words, layout).map(({ word }) => word);
  }

  function tapped(key: Key) {
    if (key.kind === "hide") onHide();
    else if (key.kind === "erase") composer.eraseOnKeys();
    else composer.typeOnKeys(key.kind === "space" ? " " : key.text);
  }

  function pointOn(event: PointerEvent & { currentTarget: HTMLElement }): Point {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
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
    {:else if touch?.swipes}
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
  <div
    class="keys"
    aria-hidden="true"
    data-keeps-its-touches
    style:block-size="{keyRows * keyHeight}px"
    bind:clientWidth={width}
    onpointerdown={fingerDown}
    onpointermove={fingerMoved}
    onpointerup={fingerLifted}
    onpointercancel={fingerTakenAway}
    ontouchend={keepTheTapFromWhatLiesBeneath}
  >
    {#each keys as key (key.text)}
      <div
        class={["cap", { pressed: key.text === pressed?.text }]}
        data-key={key.text}
        data-key-kind={key.kind}
        style:left="{key.left}px"
        style:top="{key.top}px"
        style:width="{key.width}px"
        style:height="{keyHeight}px"
      >
        <span>{key.text}</span>
      </div>
    {/each}
    {#if tip !== undefined}
      <svg class="trail">
        <polyline points={trail.map(({ x, y }) => `${x},${y}`).join(" ")} />
        <circle cx={tip.x} cy={tip.y} r="9" />
      </svg>
    {/if}
  </div>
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

  .keys {
    position: relative;
    align-self: center;
    inline-size: 100%;
    max-inline-size: 560px;
    background: var(--color-surface);
    cursor: default;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .cap {
    position: absolute;
    display: flex;
    box-sizing: border-box;
    padding: 3px 2px;
    pointer-events: none;
  }

  .cap > span {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--color-border);
    border-radius: 7px;
    background: var(--color-raised);
    font-family: var(--font-mono);
    font-size: 1.0625rem;
  }

  .cap[data-key-kind="sign"] > span {
    color: var(--color-kind-flag);
    font-weight: 700;
  }

  .cap[data-key-kind="space"] > span,
  .cap[data-key-kind="erase"] > span,
  .cap[data-key-kind="hide"] > span {
    color: var(--color-muted);
    font-family: var(--font-ui);
    font-size: 0.875rem;
  }

  .cap.pressed > span {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 30%, var(--color-raised));
  }

  .trail {
    position: absolute;
    inset: 0;
    z-index: 2;
    inline-size: 100%;
    block-size: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .trail polyline {
    fill: none;
    stroke: var(--color-accent);
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 5;
    opacity: 0.75;
  }

  .trail circle {
    fill: var(--color-accent);
    opacity: 0.9;
  }
</style>

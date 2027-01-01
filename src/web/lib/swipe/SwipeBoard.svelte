<script lang="ts">
  import { onDestroy, untrack } from "svelte";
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
  import { isASwipe } from "./swipe-match";

  interface Props {
    onFingerDown(): void;
    onFingerMoved(trail: readonly Point[] | null, layout: Layout): void;
    onSwiped(trail: readonly Point[], layout: Layout): void;
    onTapped(key: Key): void;
    onCancelled(): void;
  }

  interface Touch {
    pointer: number;
    key: Key;
    layout: Layout;
    points: readonly Point[];
    swipes: boolean;
    cancels: boolean;
  }

  let { onFingerDown, onFingerMoved, onSwiped, onTapped, onCancelled }: Props = $props();

  const liftAboveTheKeysCancels = 60;
  const msBetweenLooksAtTheTrail = 80;
  const pointsOfTheTrailShown = 120;

  let width = $state(0);
  let touch = $state.raw<Touch | null>(null);
  let lookedAt: Touch | null = null;
  let nextLook: ReturnType<typeof setTimeout> | undefined;

  const layout = $derived(lettersLaidOut(width));
  const keys = $derived(width === 0 ? [] : keysLaidOut(layout));
  const pressed = $derived(touch?.swipes ? undefined : touch?.key);
  const trail = $derived(touch?.swipes ? touch.points.slice(-pointsOfTheTrailShown) : []);
  const tip = $derived(trail.at(-1));

  $effect(() => {
    const areHidden = width === 0;
    if (areHidden) untrack(takeTheFingerAway);
  });

  onDestroy(takeTheFingerAway);

  function fingerDown(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (touch !== null || event.button !== 0) return;
    const at = pointOn(event);
    const key = keyAt(at, keys);
    if (key === undefined) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    onFingerDown();
    const pointer = event.pointerId;
    touch = { pointer, key, layout, points: [at], swipes: false, cancels: false };
  }

  function fingerMoved(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (touch?.pointer !== event.pointerId) return;
    const cameBack = touch.cancels;
    touch = movedTo(pointOn(event), touch);
    if (!touch.swipes) return;
    if (touch.cancels) onFingerMoved(null, touch.layout);
    else if (cameBack) onFingerMoved(touch.points, touch.layout);
    else lookAtTheTrail();
  }

  function fingerLifted(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (touch?.pointer !== event.pointerId) return;
    const at = pointOn(event);
    const lifted = movedTo(at, touch);
    letGo();
    if (lifted.cancels) onCancelled();
    else if (lifted.swipes) onSwiped(lifted.points, lifted.layout);
    else if (keyAt(at, keys) === lifted.key) onTapped(lifted.key);
  }

  function fingerTakenAway(event: PointerEvent) {
    if (touch?.pointer === event.pointerId) takeTheFingerAway();
  }

  function takeTheFingerAway() {
    const swiped = touch?.swipes ?? false;
    letGo();
    if (swiped) onCancelled();
  }

  function keepTheTapFromWhatLiesBeneath(board: HTMLElement) {
    const evenOnceTheHideKeyRemovedTheBoard = (event: TouchEvent) => event.preventDefault();
    board.addEventListener("touchend", evenOnceTheHideKeyRemovedTheBoard);
  }

  function movedTo(at: Point, before: Touch): Touch {
    const points = [...before.points, at];
    const swipes =
      before.swipes || (before.key.kind === "letter" && isASwipe(points, before.layout));
    return { ...before, points, swipes, cancels: swipes && at.y < -liftAboveTheKeysCancels };
  }

  function lookAtTheTrail() {
    if (nextLook !== undefined || touch === null || touch.cancels || touch === lookedAt) return;
    lookedAt = touch;
    onFingerMoved(touch.points, touch.layout);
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

  function pointOn(event: PointerEvent & { currentTarget: HTMLElement }): Point {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
</script>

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
  {@attach keepTheTapFromWhatLiesBeneath}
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

<style>
  .keys {
    position: relative;
    flex: none;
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

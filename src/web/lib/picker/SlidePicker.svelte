<script
  lang="ts"
  generics="Item extends { label: string; description?: string; kind: string; usual?: true }"
>
  import { untrack } from "svelte";
  import { on } from "svelte/events";
  import {
    fisheyeFor,
    focusRow,
    hasLevels,
    heightOfPlace,
    heightOnTrack,
    rowBetweenLevels,
    rowsAround,
    rowsThatFit,
    trackFor,
    type Anchor,
    type Fisheye,
    type RowBox,
  } from "./fisheye";
  import { inLetterOrder, railMarks } from "./letter-order";
  import { listed } from "./listed";
  import type { SlideList } from "./slide-list";
  import {
    beginsInTheEdge,
    edgeWidth,
    firstMoveIsInward,
    hasLeftTheStart,
    hasSlidIn,
    lettersReturnShare,
    lifted,
    namesStartShare,
    slideMovedTo,
    slideOpenedAt,
    type Point,
    type Screen,
    type Slide,
  } from "./slide-pick";

  interface Props {
    list: SlideList;
    items: readonly Item[];
    moreOnTheMachine: boolean;
    lineAround(item: Item): { before: string; word: string; after: string };
    onPick(item: Item): void;
  }

  interface Followed {
    finger: number;
    startedAt: Point;
    slidesIn: boolean;
    stopHearing(): void;
  }

  interface OpenList {
    items: readonly Item[];
    leftOut: number;
    moreOnTheMachine: boolean;
    fisheye: Fisheye;
    screen: Screen;
    height: number;
  }

  let { list, items, moreOnTheMachine, lineAround, onPick }: Props = $props();

  const levelChangeTakesMs = 140;
  const namesLeftOfTheFinger = 78;
  const lettersRightOfTheNames = 32;
  const focusSticksOut = 14;
  const rowFontSize = 20;
  const rowBoxHeight = 26;

  let root: HTMLDivElement;
  let followed: Followed | undefined;
  let open = $state.raw<OpenList>();
  let slide = $state.raw<Slide>();
  let railAnchor = $state.raw<Anchor>();
  let shareOfNames = $state(0);
  let heightOnScreen = $state(0);
  let bannerEnd = $state(0);

  const atTheNames = $derived(slide?.level === "names");
  const drawing = $derived(open && slide ? drawingOf(open, slide) : undefined);
  const letters = $derived(open ? lettersOf(open, railAnchor) : []);

  $effect(() => {
    const stops = [
      on(document, "touchstart", fingerDown, { passive: true }),
      ...hearTheFinger(document),
    ];
    return () => {
      stops.forEach((stop) => stop());
      letGo();
    };
  });

  $effect(() => {
    if (items.length === 0) untrack(letGo);
  });

  $effect(() => {
    if (heightOnScreen === 0) untrack(letGo);
  });

  $effect(() => {
    const wanted = atTheNames ? 1 : 0;
    return untrack(() => growTheRowsTo(wanted));
  });

  function growTheRowsTo(wanted: number): () => void {
    if (shareOfNames === wanted) return () => undefined;
    let drawnAt = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const change = Math.max(0, now - drawnAt) / levelChangeTakesMs;
      drawnAt = now;
      shareOfNames =
        wanted > shareOfNames
          ? Math.min(wanted, shareOfNames + change)
          : Math.max(wanted, shareOfNames - change);
      if (shareOfNames !== wanted) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }

  function hearTheFinger(
    element: EventTarget,
    hears: () => boolean = () => true,
  ): Array<() => void> {
    const whenHeard = (handle: (event: TouchEvent) => void) => (event: Event) => {
      if (hears()) handle(event as TouchEvent);
    };
    return [
      on(element, "touchmove", whenHeard(fingerMoved), { passive: false, capture: true }),
      on(element, "touchend", whenHeard(fingerLifted)),
      on(element, "touchcancel", whenHeard(fingerTakenAway)),
    ];
  }

  function fingerDown(event: TouchEvent) {
    const listIsOpen = open !== undefined;
    if (event.touches.length > 1 && listIsOpen) return;
    letGo();
    if (event.touches.length > 1) return;
    const touch = event.touches[0]!;
    const startedAt = pointOf(touch);
    if (!beginsInTheEdge(startedAt, root.clientWidth) || !couldPick(touch.target)) return;
    followed = {
      finger: touch.identifier,
      startedAt,
      slidesIn: false,
      stopHearing: hearOnceItLeftThePage(touch.target),
    };
  }

  function hearOnceItLeftThePage(touched: EventTarget): () => void {
    const leftThePage = () => touched instanceof Node && !touched.isConnected;
    const stops = hearTheFinger(touched, leftThePage);
    return () => stops.forEach((stop) => stop());
  }

  function couldPick(touched: EventTarget): boolean {
    const keepsItsTouches =
      touched instanceof Element &&
      touched.closest('[role="menu"], [data-keeps-its-touches]') !== null;
    return (
      items.length > 0 &&
      !keepsItsTouches &&
      root.checkVisibility() &&
      document.querySelector("dialog:modal") === null
    );
  }

  function fingerMoved(event: TouchEvent) {
    const at = followedPoint(event);
    if (at === undefined || followed === undefined) return;
    const { startedAt } = followed;
    if (!followed.slidesIn) {
      if (!hasLeftTheStart(startedAt, at)) return;
      if (!firstMoveIsInward(startedAt, at)) return letGo();
      followed.slidesIn = true;
    }
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
    if (open !== undefined && slide !== undefined) moveTo(at, open, slide);
    else if (hasSlidIn(startedAt, at) && items.length > 0) openAt(startedAt, at);
  }

  function openAt(startedAt: Point, at: Point) {
    const height = root.clientHeight;
    const screen = { width: root.clientWidth, track: trackFor(height) };
    if (!root.checkVisibility() || rowsThatFit(screen.track) < 1) return letGo();
    const shown =
      list === "fits"
        ? listed(items, rowsThatFit(screen.track))
        : { items: inLetterOrder(items), leftOut: 0 };
    const fisheye = fisheyeFor(shown.items.length, screen.track, at.y);
    open = { ...shown, moreOnTheMachine, fisheye, screen, height };
    slide = slideOpenedAt(startedAt, at, fisheye, screen);
    railAnchor = undefined;
    shareOfNames = 0;
  }

  function moveTo(at: Point, { fisheye, screen }: OpenList, before: Slide) {
    const after = slideMovedTo(before, at, fisheye, screen);
    if (after === before) return;
    const wentUpOrDownAtTheLetters = after.anchor === before.anchor;
    if (wentUpOrDownAtTheLetters) railAnchor = after.anchor;
    slide = after;
  }

  function fingerLifted(event: TouchEvent) {
    if (followedPoint(event) === undefined) return;
    const picked = root.checkVisibility() ? itemUnderTheFinger() : undefined;
    letGo();
    if (picked !== undefined) onPick(picked);
  }

  function itemUnderTheFinger(): Item | undefined {
    if (open === undefined || slide === undefined) return undefined;
    const lift = lifted(slide);
    return lift.kind === "picked" ? open.items[lift.index] : undefined;
  }

  function fingerTakenAway(event: TouchEvent) {
    if (followedPoint(event) !== undefined) letGo();
  }

  function letGo() {
    followed?.stopHearing();
    followed = undefined;
    open = undefined;
    slide = undefined;
  }

  function followedPoint(event: TouchEvent): Point | undefined {
    const touch = [...event.changedTouches].find((each) => each.identifier === followed?.finger);
    return touch && pointOf(touch);
  }

  function pointOf(touch: Touch): Point {
    const box = root.getBoundingClientRect();
    return { x: touch.clientX - box.left, y: touch.clientY - box.top };
  }

  function drawingOf(shown: OpenList, { at, focus, level, cancelling }: Slide) {
    const { fisheye, screen } = shown;
    const { width, track } = screen;
    const levels = hasLevels(fisheye);
    const row = rowBetweenLevels(fisheye, shareOfNames);
    const focusHeight = levels ? heightOnTrack(at.y, track) : heightOfPlace(focus, fisheye, track);
    const namesEnd = Math.min(width - 100, Math.max(width * 0.36, at.x - namesLeftOfTheFinger));
    const focused = Math.floor(focus);
    const ceiling = Math.max(track.top, bannerEnd);
    const boxes = rowsAround({ focus, focusHeight, row, ceiling }, fisheye.count, shown.height);
    const rowOf = (box: RowBox) => rowDrawing(box, shown, { row, namesEnd, focused, cancelling });
    const item = shown.items[focused]!;
    const focusedBox = boxes.find(({ index }) => index === focused)!;
    return {
      cancelling,
      item,
      line: lineAround(item),
      says: whatALiftDoes(shown, { level, cancelling }),
      rows: boxes.map(rowOf),
      description: cancelling ? undefined : item.description,
      descriptionEnd: namesEnd - focusSticksOut,
      descriptionTop: middleOf(focusedBox) + 7,
      lettersEnd: width - namesEnd - lettersRightOfTheNames,
      placeOnTheLetters: heightOfPlace(focus, fisheye, track, railAnchor),
      levelLine: levels && !cancelling ? levelLineOf(level, width) : undefined,
      width,
    };
  }

  function rowDrawing(
    box: RowBox,
    { items, screen }: OpenList,
    around: { row: number; namesEnd: number; focused: number; cancelling: boolean },
  ) {
    const item = items[box.index]!;
    const focused = box.index === around.focused;
    const swell = (box.height - around.row) / (focusRow - around.row);
    const scale = fontSizeFor(box.height) / rowFontSize;
    const end = around.namesEnd - focusSticksOut * swell;
    const roomForTheDescription = focused && item.description ? 7 : 0;
    const top = middleOf(box) - roomForTheDescription - rowBoxHeight / 2;
    return {
      index: box.index,
      item,
      focused,
      opacity: around.cancelling ? 0.3 : 0.45 + 0.55 * swell,
      maxWidth: Math.max(40, (end - 6) / scale),
      transform: `translate(${end - screen.width}px, ${top}px) scale(${scale})`,
    };
  }

  function whatALiftDoes(
    { items, leftOut, moreOnTheMachine, fisheye }: OpenList,
    { level, cancelling }: Pick<Slide, "level" | "cancelling">,
  ): string {
    if (cancelling) return "Lift to cancel: the line stays as it is";
    const count = items.length;
    if (leftOut > 0) {
      const offered = `${moreOnTheMachine ? "over " : ""}${count + leftOut}`;
      return `Lift to add · ${count} of ${offered}, the rest through the filter`;
    }
    const listedCount = moreOnTheMachine ? `the first ${count}` : count;
    if (!hasLevels(fisheye)) return `Lift to add · ${listedCount} in the list`;
    if (level === "names") return "Lift to add · name by name, slide right for the letters";
    return `Lift to add · ${listedCount} by letter, slide left for the names`;
  }

  function levelLineOf(level: Slide["level"], width: number) {
    return level === "letters"
      ? { to: "names", text: "‹ names", left: width * namesStartShare }
      : { to: "letters", text: "letters ›", left: width * lettersReturnShare };
  }

  function lettersOf({ items, fisheye, screen }: OpenList, anchor: Anchor | undefined) {
    const heightOf = (index: number) => heightOfPlace(index + 0.5, fisheye, screen.track, anchor);
    return railMarks(items, heightOf).map((mark) => ({ ...mark, top: heightOf(mark.index) }));
  }

  function fontSizeFor(height: number): number {
    return height < 12 ? Math.max(3.5, height * 0.82) : Math.min(21, 9.8 + (height - 12) * 0.33);
  }

  function middleOf(box: RowBox): number {
    return box.top + box.height / 2;
  }

  function onOneRow(text: string): string {
    return text.replaceAll("\n", "↵");
  }

  function colourOf(item: Item): string {
    return `var(--color-kind-${item.kind})`;
  }
</script>

<div
  class="slide-picker"
  aria-hidden="true"
  bind:this={root}
  bind:clientHeight={heightOnScreen}
  style:--edge-width="{edgeWidth}px"
>
  {#if items.length > 0}
    <div class="edge">‹</div>
  {/if}
  {#if drawing}
    <div class={["list", { cancelling: drawing.cancelling }]}>
      <div class="scrim"></div>
      <div class="banner-room" bind:offsetHeight={bannerEnd}>
        <div class="banner">
          <p class="will" style:--kind-color={colourOf(drawing.item)}>
            <span class="before">$ {onOneRow(drawing.line.before)}</span>
            <b>{onOneRow(drawing.line.word)}</b>
            <span class="after">{onOneRow(drawing.line.after).trimEnd()}</span>
          </p>
          <p class="say">{drawing.says}</p>
        </div>
      </div>
      <p class="cancel-zone"><b>✕</b><span>lift here to cancel</span></p>
      {#if drawing.levelLine}
        <p
          class="level-line"
          data-to={drawing.levelLine.to}
          style:inset-inline-start="{drawing.levelLine.left}px"
        >
          <span>{drawing.levelLine.text}</span>
        </p>
      {/if}
      <div class="rail" style:--rail-end="{drawing.lettersEnd}px">
        <i style:inset-block-start="{drawing.placeOnTheLetters}px"></i>
        {#each letters as { text, index, top } (`${text}-${index}`)}
          <span class={{ two: [...text].length > 1 }} style:inset-block-start="{top}px">
            {text}
          </span>
        {/each}
      </div>
      {#each drawing.rows as row (row.index)}
        <div
          class={["row", { focus: row.focused }]}
          style:--kind-color={colourOf(row.item)}
          style:max-inline-size="{row.maxWidth}px"
          style:opacity={row.opacity}
          style:transform={row.transform}
        >
          {row.item.label}
        </div>
      {/each}
      {#if drawing.description}
        <p
          class="about"
          style:max-inline-size="{drawing.descriptionEnd - 6}px"
          style:transform="translate({drawing.descriptionEnd - drawing.width}px, {drawing.descriptionTop}px)"
        >
          {drawing.description}
        </p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .slide-picker {
    position: fixed;
    inset-inline: 0;
    inset-block-start: var(--viewport-top, 0px);
    block-size: var(--viewport-height, 100dvh);
    z-index: 2;
    display: none;
    overflow: hidden;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
  }

  @media (pointer: coarse) {
    .slide-picker {
      display: block;
    }
  }

  p {
    margin: 0;
  }

  .edge {
    position: absolute;
    inset-inline-end: 0;
    inset-block: 60px 30px;
    inline-size: var(--edge-width);
    display: grid;
    place-items: center;
    box-sizing: border-box;
    border-inline-end: 3px solid color-mix(in srgb, var(--color-accent) 55%, transparent);
    color: var(--color-accent);
    font-size: 18px;
  }

  @media (width < 720px) {
    .edge {
      inset-block: 30px calc(60px + 30px + env(safe-area-inset-bottom));
    }
  }

  :global(:root:has(dialog:modal)) .edge {
    display: none;
  }

  .list,
  .scrim {
    position: absolute;
    inset: 0;
  }

  .scrim {
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--color-bg) 86%, transparent),
      color-mix(in srgb, var(--color-bg) 97%, transparent) 50%
    );
  }

  .banner-room {
    position: absolute;
    z-index: 3;
    inset-block-start: 0;
    inset-inline: 0;
    padding: max(8px, env(safe-area-inset-top)) 8px 0;
  }

  .banner {
    padding: 8px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    box-shadow: 0 6px 18px rgb(0 0 0 / 0.3);
  }

  .cancelling .banner {
    border-color: var(--color-fail);
  }

  .will {
    display: flex;
    overflow: hidden;
    font-family: var(--font-mono);
    white-space: pre;
  }

  .will b {
    flex: 0 1 auto;
    overflow: hidden;
    color: var(--kind-color);
    text-overflow: ellipsis;
  }

  .before,
  .after {
    flex: 0 1000 auto;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .say {
    margin-block-start: 2px;
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .cancel-zone {
    position: absolute;
    inset-block: 70px 0;
    inset-inline-end: 0;
    inline-size: var(--edge-width);
    box-sizing: border-box;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 6px;
    border-inline-start: 1px dashed var(--color-border);
    color: var(--color-muted);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .cancel-zone b {
    font-size: 0.875rem;
    font-weight: 400;
  }

  .cancel-zone span {
    writing-mode: vertical-rl;
    white-space: nowrap;
  }

  .cancelling .cancel-zone {
    border-color: var(--color-fail);
    background: color-mix(in srgb, var(--color-fail) 16%, transparent);
    color: var(--color-fail);
  }

  .level-line {
    position: absolute;
    inset-block: 70px 0;
    inline-size: 0;
    border-inline-start: 1px dashed color-mix(in srgb, var(--color-accent) 55%, transparent);
  }

  .level-line span {
    position: absolute;
    inset-block-start: 8px;
    padding: 2px 7px;
    border: 1px solid color-mix(in srgb, var(--color-accent) 55%, transparent);
    border-radius: 999px;
    background: var(--color-bg);
    color: var(--color-accent);
    font-size: 0.6875rem;
    white-space: nowrap;
  }

  .level-line[data-to="names"] span {
    inset-inline-end: 5px;
  }

  .level-line[data-to="letters"] span {
    inset-inline-start: 4px;
  }

  .rail span {
    position: absolute;
    inset-inline-end: var(--rail-end);
    color: var(--color-text);
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
    transform: translateY(-50%);
  }

  .rail span.two {
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 9px;
    font-weight: 400;
  }

  .rail i {
    position: absolute;
    inset-inline-end: calc(var(--rail-end) - 9px);
    inline-size: 4px;
    block-size: 14px;
    margin-block-start: -7px;
    border-radius: 2px;
    background: var(--color-accent);
  }

  .row {
    position: absolute;
    inset-inline-end: 0;
    inset-block-start: 0;
    box-sizing: border-box;
    block-size: 26px;
    padding: 0 8px;
    border-radius: 8px;
    color: var(--kind-color);
    font-family: var(--font-mono);
    font-size: 20px;
    line-height: 26px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transform-origin: 100% 50%;
  }

  .row.focus {
    background: var(--color-raised);
    box-shadow: 0 0 0 1.5px var(--kind-color);
    font-weight: 700;
  }

  .cancelling .row.focus {
    background: transparent;
    box-shadow: none;
    font-weight: 400;
  }

  .about {
    position: absolute;
    inset-inline-end: 0;
    inset-block-start: 0;
    box-sizing: border-box;
    padding: 0 8px;
    color: var(--color-muted);
    font-size: 12px;
    line-height: 15px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>

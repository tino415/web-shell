<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import type { ActiveMinibuffer, Candidate, Editor } from "../kernel/contract";
  import type { Key, Layout, Point } from "../swipe/key-layout";
  import { candidatesSwiped } from "../swipe/name-words";
  import { recallSheetBody, rememberSheetBody } from "../swipe/panel-body";
  import SwipeBoard from "../swipe/SwipeBoard.svelte";
  import { keepFocus } from "./keep-focus";

  interface Props {
    editor: Editor;
    active: ActiveMinibuffer;
  }

  interface Swipe {
    trail: readonly Point[];
    layout: Layout;
  }

  interface SwipedName {
    before: string;
    taken: Candidate;
    others: readonly Candidate[];
  }

  let { editor, active }: Props = $props();

  const namesInTheRow = 3;
  const tallEnoughForKeys = new MediaQuery(
    "(min-height: 560px), (pointer: coarse) and (min-device-height: 560px)",
  );
  const leavesRoomForKeys = new MediaQuery("(min-height: 450px)");

  let input: HTMLInputElement | undefined = $state();
  let list: HTMLElement | undefined = $state();
  let wordsRow: HTMLElement | undefined = $state();
  let typed: string | undefined;
  let body = $state(recallSheetBody(globalThis.matchMedia?.bind(globalThis)));
  let keysArePutAway = $state(false);
  let keysAreAskedFor = $state(false);
  let swipe = $state.raw<Swipe | null>(null);
  let cancels = $state(false);
  let scrolledToBeforeTheSwipe = 0;
  let missedOn = $state<string | null>(null);
  let lastSwiped = $state.raw<SwipedName | null>(null);

  const value = $derived(active.input);
  const offersKeys = $derived(active.takesOnlyAListedName && tallEnoughForKeys.current);
  const showsKeys = $derived(
    offersKeys &&
      body === "keys" &&
      !keysArePutAway &&
      (keysAreAskedFor || leavesRoomForKeys.current),
  );
  const underTheFinger = $derived(
    swipe === null || cancels ? [] : bestNames(swipe).slice(0, namesInTheRow),
  );
  const marked = $derived(
    underTheFinger[0] === undefined
      ? active.selected
      : active.candidates.indexOf(underTheFinger[0]),
  );
  const swiped = $derived(lastSwiped?.taken.value === value ? lastSwiped : null);
  const missed = $derived(missedOn === value);

  onMount(() => input?.focus());

  $effect(() => showTheMarkedName(marked, showsKeys));

  $effect(() => startAtTheFirstName(value));

  $effect(() => {
    if (input && value !== typed) input.scrollLeft = input.scrollWidth;
  });

  function showTheMarkedName(index: number, _besideTheKeys: boolean) {
    const row = list?.querySelectorAll<HTMLElement>(".candidate")[index];
    row?.scrollIntoView?.({ block: "nearest" });
  }

  function startAtTheFirstName(_forInput: string) {
    untrack(() => {
      if (list) list.scrollTop = 0;
      if (wordsRow) wordsRow.scrollLeft = 0;
    });
  }

  function type(text: string) {
    typed = text;
    fillIn(text);
  }

  function fillIn(text: string) {
    missedOn = null;
    lastSwiped = null;
    editor.minibuffer.setInput(text);
  }

  function switchTheKeys() {
    body = showsKeys ? "list" : "keys";
    keysArePutAway = false;
    keysAreAskedFor = body === "keys";
    rememberSheetBody(body);
  }

  function onFingerDown() {
    missedOn = null;
    scrolledToBeforeTheSwipe = list?.scrollTop ?? 0;
  }

  function onFingerMoved(trail: readonly Point[] | null, layout: Layout) {
    cancels = trail === null;
    if (trail !== null) swipe = { trail, layout };
  }

  function onSwiped(trail: readonly Point[], layout: Layout) {
    letGo();
    const [taken, ...others] = bestNames({ trail, layout }).slice(0, namesInTheRow);
    if (taken === undefined) missedOn = value;
    else if (taken.value === value) editor.minibuffer.setInput(value);
    else take({ before: value, taken, others });
  }

  function onTapped(key: Key) {
    if (key.kind === "hide") keysArePutAway = true;
    else if (key.kind === "erase") fillIn(swiped?.before ?? withoutItsLastCharacter(value));
    else fillIn(value + (key.kind === "space" ? " " : key.text));
  }

  function letGo() {
    swipe = null;
    cancels = false;
    if (list) list.scrollTop = scrolledToBeforeTheSwipe;
  }

  function takeInstead(name: Candidate, { before, taken, others }: SwipedName) {
    take({ before, taken: name, others: others.map((other) => (other === name ? taken : other)) });
  }

  function take(name: SwipedName) {
    fillIn(name.taken.value);
    lastSwiped = name;
  }

  function bestNames({ trail, layout }: Swipe): Candidate[] {
    return candidatesSwiped(trail, active.candidates, layout);
  }

  function withoutItsLastCharacter(text: string): string {
    return [...text].slice(0, -1).join("");
  }

  function wordsApartFrom(others: readonly Candidate[], name: Candidate): string {
    const isAmbiguous = others.some((other) => other !== name && wordsOf(other) === wordsOf(name));
    return isAmbiguous ? name.value : wordsOf(name);
  }

  function wordsOf({ label, value }: Candidate): string {
    return label ?? value;
  }
</script>

<section class="sheet" data-testid="minibuffer" aria-label={active.prompt}>
  {#if active.candidates.length > 0}
    <ul class="candidates" bind:this={list} role="listbox" aria-label="Candidates">
      {#each active.candidates as candidate, index (index)}
        <li
          class="candidate"
          role="option"
          aria-selected={index === marked}
          onpointerdown={keepFocus}
          onclick={() => editor.minibuffer.pick(candidate)}
          onkeydown={() => undefined}
        >
          <span class="value">{wordsOf(candidate)}</span>
          {#if candidate.detail}
            <span class="detail">{candidate.detail}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <div class="prompt-line">
    <label class="prompt-and-field">
      <span class="prompt">{active.prompt}</span>
      <input
        bind:this={input}
        class="input"
        data-testid="minibuffer-input"
        type="text"
        {value}
        inputmode={showsKeys ? "none" : undefined}
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        {...{ autocorrect: "off" }}
        enterkeyhint="go"
        oninput={(event) => type(event.currentTarget.value)}
      />
    </label>
    {#if offersKeys}
      <button
        type="button"
        class="body-switch"
        aria-pressed={showsKeys}
        onpointerdown={keepFocus}
        onclick={switchTheKeys}
      >
        <span aria-hidden="true">〰</span> Swipe
      </button>
    {/if}
  </div>
  {#if showsKeys}
    <div class="swipe" role="presentation" onpointerdown={keepFocus}>
      <div class="words" bind:this={wordsRow}>
        {#if cancels}
          <span class="says">Lift to cancel: the field stays as it is</span>
        {:else if swipe !== null}
          {#each underTheFinger as name, index (name)}
            <span class={["word", { first: index === 0 }]}>
              {wordsApartFrom(underTheFinger, name)}
            </span>
          {:else}
            <span class="says">No listed name fits yet</span>
          {/each}
        {:else if missed && swiped !== null}
          <span class="says">No listed name fits that swipe. ⌫ takes the name back</span>
        {:else if missed}
          <span class="says">No listed name fits that swipe</span>
        {:else if swiped !== null && swiped.others.length > 0}
          <span class="says">or</span>
          {#each swiped.others as name (name)}
            <button type="button" class="word" onclick={() => takeInstead(name, swiped)}>
              {wordsApartFrom([swiped.taken, ...swiped.others], name)}
            </button>
          {/each}
        {:else if swiped !== null}
          <span class="says">⌫ takes the name back</span>
        {:else}
          <span class="says">Swipe a listed name, or tap to type</span>
        {/if}
      </div>
      <SwipeBoard {onFingerDown} {onFingerMoved} {onSwiped} {onTapped} onCancelled={letGo} />
    </div>
  {/if}
  <div class="actions">
    <button
      type="button"
      class="action"
      data-testid="minibuffer-quit"
      onpointerdown={keepFocus}
      onclick={() => editor.minibuffer.quit()}
    >
      Cancel
    </button>
    <button
      type="button"
      class="action ok"
      data-testid="minibuffer-accept"
      onpointerdown={keepFocus}
      onclick={() => editor.minibuffer.accept()}
    >
      OK
    </button>
  </div>
</section>

<style>
  .sheet {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    max-block-size: 100%;
    overflow-y: auto;
    background: var(--color-surface);
    border-block-start: 1px solid var(--color-border);
  }

  .prompt-line {
    display: flex;
    flex: 0 0 auto;
    align-items: end;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
  }

  .prompt-and-field {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    min-inline-size: 0;
  }

  .prompt {
    color: var(--color-muted);
    overflow-wrap: anywhere;
  }

  .input {
    flex: 1 1 50%;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1rem;
  }

  .input:focus {
    outline: 2px solid var(--color-accent);
    outline-offset: -1px;
  }

  .body-switch {
    flex: none;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
  }

  .body-switch[aria-pressed="true"] {
    border-color: var(--color-accent);
    color: var(--color-accent);
  }

  .swipe {
    display: flex;
    flex: none;
    flex-direction: column;
  }

  .words {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: calc(var(--size-tap) + var(--space-2));
    padding: 0 var(--space-3) var(--space-2);
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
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
    color: var(--color-text);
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

  .actions {
    display: flex;
    flex: 0 0 auto;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-block-start: 1px solid var(--color-border);
  }

  .action {
    min-inline-size: calc(var(--size-tap) * 2);
    min-block-size: var(--size-tap);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }

  .ok {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
</style>

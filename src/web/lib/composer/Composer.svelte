<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { defaultSlideList } from "../picker/slide-list";
  import SlidePicker from "../picker/SlidePicker.svelte";
  import { ComposerState } from "./composer-state.svelte";
  import type { ComposerProps } from "./contract";
  import HistoryPalette from "./HistoryPalette.svelte";
  import { defaultInputMode } from "./input-mode";
  import TapComposer from "./TapComposer.svelte";
  import TypeComposer from "./TypeComposer.svelte";

  let {
    line = $bindable(""),
    folded = $bindable(false),
    cwd,
    home,
    disabled,
    session,
    savedLines,
    pickedWord,
    commandNames,
    slideList,
    panelBody,
    complete,
    searchHistory,
    onRun,
    onSave,
    onForget,
    onPanelBody,
  }: ComposerProps = $props();

  const composer = new ComposerState(
    {
      complete: (request) => complete(request),
      searchHistory: (query, limit) => searchHistory(query, limit),
      onRun: (ran) => onRun(ran),
      onSave: (line) => onSave(line),
      onForget: (line) => onForget(line),
    },
    {
      line: untrack(() => line),
      mode: defaultInputMode(globalThis.matchMedia?.bind(globalThis)),
      panelBody: untrack(() => panelBody),
    },
  );

  $effect.pre(() => {
    const fromOutside = line;
    untrack(() => composer.adoptLine(fromOutside));
  });

  $effect.pre(() => {
    const own = composer.line;
    untrack(() => {
      if (line !== own) line = own;
    });
  });

  $effect.pre(() => {
    const fromOutside = folded;
    untrack(() => (composer.folded = fromOutside));
  });

  $effect.pre(() => {
    const own = composer.folded;
    untrack(() => {
      if (folded !== own) folded = own;
    });
  });

  $effect.pre(() => {
    const fromOutside = disabled;
    untrack(() => (composer.disabled = fromOutside));
  });

  $effect.pre(() => {
    const [openSession, folder] = [session, cwd];
    untrack(() => composer.movedTo(openSession, folder));
  });

  $effect.pre(() => {
    const fromOutside = savedLines;
    untrack(() => (composer.savedLines = fromOutside));
  });

  $effect.pre(() => {
    const fromOutside = commandNames ?? [];
    untrack(() => (composer.commandNames = fromOutside));
  });

  let toldPanelBody = composer.panelBody;
  $effect.pre(() => {
    const own = composer.panelBody;
    untrack(() => {
      if (own !== toldPanelBody) onPanelBody?.(own);
      toldPanelBody = own;
    });
  });

  $effect.pre(() => {
    if (pickedWord !== undefined) untrack(() => composer.closeMenu());
  });

  const everything = $derived((slideList ?? defaultSlideList) === "all");

  let section: HTMLElement;

  export function takeFocus({ mayOpenKeyboard }: { mayOpenKeyboard: boolean }) {
    section.querySelector<HTMLElement>(mayOpenKeyboard ? ".unfold, .field" : ".unfold")?.focus();
  }

  export function replaceLine(line: string) {
    composer.replaceLine(line);
  }

  export function addWord(raw: string): boolean {
    return composer.addWord(raw);
  }

  export function addPickedWord(text: string): boolean {
    return composer.addPickedWord(text);
  }

  export function reloadRecent() {
    composer.reloadRecent();
  }

  export function closeSuggestions() {
    composer.closeMenu();
  }

  onDestroy(() => composer.dispose());
</script>

<section
  class="composer"
  data-mode={composer.mode}
  aria-label="Command composer"
  bind:this={section}
>
  {#if composer.mode === "tap"}
    <TapComposer {composer} {cwd} {home} />
  {:else}
    <TypeComposer {composer} {cwd} {home} />
  {/if}
  {#if composer.history.isOpen}
    <HistoryPalette {composer} />
  {/if}
  {#if composer.mode === "tap" && !composer.history.isOpen}
    <SlidePicker
      list={slideList ?? defaultSlideList}
      items={everything ? composer.everyPickable : composer.pickable}
      moreOnTheMachine={everything ? composer.everyPickableCutShort : composer.cutShort}
      lineAround={(candidate) => composer.lineAround(candidate)}
      onPick={(candidate) => composer.pick(candidate)}
    />
  {/if}
</section>

<style>
  .composer {
    position: relative;
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    min-block-size: 0;
    inline-size: 100%;
    max-inline-size: 100vw;
    box-sizing: border-box;
    padding-block-end: var(--inset-of-the-last-row, env(safe-area-inset-bottom));
    background: var(--color-surface);
    border-block-start: 1px solid var(--color-border);
    color: var(--color-text);
    font-family: var(--font-ui);
    -webkit-tap-highlight-color: transparent;
  }

  :where(.composer) :global(button) {
    font: inherit;
    color: inherit;
    cursor: pointer;
    touch-action: manipulation;
  }

  :where(.composer) :global(button:disabled) {
    cursor: default;
  }

  .composer :global(:focus-visible) {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }
</style>

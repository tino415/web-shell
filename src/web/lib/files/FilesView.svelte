<script lang="ts">
  import { tick, untrack } from "svelte";
  import { shortPath } from "../../../shared/short-path";
  import type { Buffer, Editor } from "../kernel/contract";
  import { abbreviateHome } from "../machine/paths";
  import EndingChips from "./EndingChips.svelte";
  import EntryButton from "./EntryButton.svelte";
  import { kindWords, metaOf } from "./entry-format";
  import EntryPanel from "./EntryPanel.svelte";
  import type { Carried, FilesContent } from "./files-content.svelte";
  import FileViewer from "./FileViewer.svelte";
  import ListingNotices from "./ListingNotices.svelte";
  import NameFilter from "./NameFilter.svelte";
  import PathCrumbs from "./PathCrumbs.svelte";
  import { hereLabels, markedCount, newShellLabel, whatIsCarried } from "./several-sentences";

  interface Props {
    editor: Editor;
    buffer: Buffer;
  }

  let { buffer }: Props = $props();

  const files = $derived(buffer.content as FilesContent);
  const explorer = $derived(files.explorer);
  const viewer = $derived(files.viewer);
  const listing = $derived(explorer.listing);
  const places = $derived(explorer.showsPlaces ? files.places : []);
  const isCovered = $derived(files.change.panel !== undefined || viewer.file !== undefined);
  const showsEndings = $derived(
    !explorer.showsPlaces &&
      (explorer.filtersByName || explorer.ending !== undefined) &&
      explorer.endings.length > 0,
  );

  let entries: HTMLUListElement;
  let search = $state<NameFilter>();

  export function focus(): void {
    entries.focus({ preventScroll: true });
  }

  $effect(() => {
    void [explorer.path, explorer.ending, explorer.nameFilter, explorer.showsPlaces];
    entries.scrollTop = 0;
  });

  let wasCovered = false;
  $effect(() => {
    if (wasCovered && !isCovered) untrack(focusWhatArrived);
    wasCovered = isCovered;
  });

  $effect(() => {
    void files.state;
    if (document.activeElement === document.body) focus();
  });

  $effect(() => files.useAShellWhenNoneIsInUse());

  function focusWhatArrived() {
    const row = entries.querySelector<HTMLElement>(".marked .entry");
    if (row) row.focus();
    else focus();
  }

  function goToPlace(path: string) {
    void explorer.show(path);
    focus();
  }

  async function toggleNameFilter() {
    explorer.toggleNameFilter();
    await tick();
    search?.focus();
  }

  function stopFiltering() {
    explorer.showPlainList();
    focus();
  }

  function closeTheKeyboard(event: SubmitEvent) {
    event.preventDefault();
    search?.closeTheKeyboard();
  }

  function carriedWords({ does, marked }: Carried): string {
    const { home } = files;
    const from = home === undefined ? marked.folder : abbreviateHome(marked.folder, home);
    return whatIsCarried(
      does,
      marked.entries.map(({ name }) => name),
      from,
    );
  }
</script>

<section class="files" aria-label="Files" data-state={files.state}>
  <div class="browser" inert={isCovered} aria-hidden={isCovered}>
    <div class="part" inert={files.isHeld}>
      <ul
        class="entries"
        aria-label={explorer.showsPlaces ? "Places" : "Entries"}
        tabindex="-1"
        bind:this={entries}
      >
        {#if explorer.showsPlaces}
          {#each places as { label, path } (label + path)}
            <li class="item">
              <EntryButton
                kind="directory"
                name={label}
                meta={shortPath(path, files.home, 48)}
                onclick={() => goToPlace(path)}
              />
            </li>
          {/each}
        {:else}
          {#if listing.shows === "entries"}
            {#each listing.rows as entry}
              {const isMarked = $derived(files.state === "marking" && files.isMarked(entry))}
              {const isSetAside = $derived(files.isSetAside(entry))}
              <li
                class={[
                  "item",
                  { checked: isMarked, marked: files.hasArrived(entry), aside: isSetAside },
                ]}
              >
                <EntryButton
                  kind={entry.kind}
                  name={entry.name}
                  meta={metaOf(entry, Date.now())}
                  label="{entry.name}, {kindWords(entry)}"
                  isBusy={entry === files.opening}
                  {isSetAside}
                  onclick={() => files.tap(entry)}
                />
                {#if files.canChange && files.state !== "carrying"}
                  {#if files.whyUnchangeable(entry) === undefined}
                    <button
                      type="button"
                      class="check"
                      role="checkbox"
                      aria-checked={isMarked}
                      aria-label="Mark {entry.name}"
                      onclick={() => files.toggle(entry)}
                    >
                      <span class="box">
                        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                          <path
                            d="M5 12.5 10 17.5 19 7"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="3"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </svg>
                      </span>
                    </button>
                  {:else}
                    <button
                      type="button"
                      class="locked"
                      aria-label="Why {entry.name} cannot be changed"
                      onclick={() => files.toggle(entry)}
                    >
                      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                        <path
                          d="M8 11V8a4 4 0 0 1 8 0v3 M6.5 11h11v8.5h-11z"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.8"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                  {/if}
                {/if}
              </li>
            {/each}
          {/if}
          <ListingNotices {explorer} />
        {/if}
      </ul>
      {#if files.carried}
        <p class="carries">{carriedWords(files.carried)}</p>
      {/if}
    </div>
    <div class="says">
      <p class={["said", { why: files.said.isWhyNot }]} role="status">{files.said.words}</p>
      {#if files.blockGoingOn !== undefined && files.canShowTheBlock}
        {const blockId = $derived(files.blockGoingOn)}
        <button type="button" class="toggle" onclick={() => void files.showBlock(blockId)}>
          Show it
        </button>
      {/if}
    </div>
    <div class="part" inert={files.isHeld}>
      {#if showsEndings}
        <div class="endings" role="group" aria-label="Files ending in">
          <EndingChips {explorer} isHeld={files.state === "marking"} />
        </div>
      {/if}
      {#if files.state === "marking"}
        <div class="marks">
          <span class="count">{markedCount(files.marks.length)}</span>
          <button type="button" class="toggle" onclick={() => files.markAll()}>All</button>
          <button type="button" class="toggle" onclick={() => files.clearMarks()}>Clear</button>
        </div>
      {:else if explorer.filtersByName}
        <form class="ask" onsubmit={closeTheKeyboard}>
          <NameFilter bind:this={search} {explorer} onStop={stopFiltering} />
        </form>
      {:else}
        <nav class="trail" aria-label="Folder">
          <PathCrumbs {explorer} home={files.home} isOnScreen={true} />
          {#if files.canChange}
            <button
              type="button"
              class="add"
              disabled={listing.shows !== "entries"}
              onclick={() => files.askForAFolderName()}
            >
              New folder
            </button>
          {:else}
            <button
              type="button"
              class="go"
              disabled={files.isStartingAShell}
              onclick={() => files.startAShell()}
            >
              {newShellLabel}
            </button>
          {/if}
        </nav>
      {/if}
      {#if files.state === "marking"}
        <div class="bar" role="toolbar" aria-label="The marked entries">
          <button type="button" onclick={() => files.carry("move")}>Move</button>
          <button type="button" onclick={() => files.carry("copy")}>Copy</button>
          <button
            type="button"
            disabled={files.marks.length !== 1}
            onclick={() => files.askForANewName()}
          >
            Rename
          </button>
          <button type="button" class="asks-delete" onclick={() => files.askWhetherToDelete()}>
            Delete…
          </button>
        </div>
      {:else if files.carried}
        <div class="bar" role="toolbar" aria-label="Where they go">
          <button type="button" onclick={() => void files.putBack()}>Cancel</button>
          {@render placesToggle()}
          <button
            type="button"
            class="does"
            disabled={!files.canPutHere}
            onclick={() => void files.putHere()}
          >
            {hereLabels[files.carried.does]}
          </button>
        </div>
      {:else}
        <div class="bar" role="toolbar" aria-label="The list">
          <button type="button" aria-pressed={explorer.filtersByName} onclick={toggleNameFilter}>
            Filter
          </button>
          {@render placesToggle()}
          <button
            type="button"
            aria-pressed={explorer.showsHidden}
            onclick={() => (explorer.showsHidden = !explorer.showsHidden)}
          >
            Hidden
          </button>
        </div>
      {/if}
    </div>
  </div>
  {#if viewer.file}
    <FileViewer
      {viewer}
      file={viewer.file}
      added={false}
      onAdd={undefined}
      onBack={() => files.backToTheFolder()}
      onClose={() => files.backToTheFolder()}
    />
  {/if}
  {#if files.change.panel}
    <EntryPanel
      change={files.change}
      panel={files.change.panel}
      home={files.home}
      onShowBlock={files.canShowTheBlock ? (blockId) => void files.showBlock(blockId) : undefined}
    />
  {/if}
</section>

{#snippet placesToggle()}
  <button type="button" aria-pressed={explorer.showsPlaces} onclick={() => explorer.togglePlaces()}>
    Places
  </button>
{/snippet}

<style>
  .files {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    min-block-size: 0;
    container-type: size;
    background: var(--color-surface);
  }

  .files > :global(*) {
    grid-area: 1 / 1;
  }

  .browser {
    display: flex;
    flex-direction: column;
    min-block-size: 0;
  }

  button {
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:disabled {
    cursor: default;
  }

  .entries {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    outline: none;
    list-style: none;
    background: var(--color-bg);
  }

  .entries > :global(*) {
    flex: none;
  }

  .item {
    display: flex;
    align-items: stretch;
    border-block-end: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
  }

  .item.marked {
    box-shadow: inset 3px 0 0 var(--color-accent);
  }

  .item.checked {
    background: color-mix(in srgb, var(--color-accent) 12%, var(--color-bg));
  }

  .item.aside :global(.entry) {
    opacity: 0.45;
  }

  .check,
  .locked {
    display: grid;
    flex: none;
    place-items: center;
    inline-size: 52px;
    border: 0;
    border-inline-start: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
    background: none;
  }

  .check:focus-visible,
  .locked:focus-visible {
    outline-offset: -2px;
  }

  .box {
    display: grid;
    place-items: center;
    inline-size: 24px;
    block-size: 24px;
    border: 2px solid var(--color-muted);
    border-radius: 6px;
    color: transparent;
  }

  .check[aria-checked="true"] .box {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
  }

  .locked {
    color: var(--color-muted);
  }

  .part {
    display: contents;
  }

  .says {
    display: flex;
    flex: none;
    align-items: center;
    border-block-start: 1px solid var(--color-border);
  }

  .says:has(> .said:only-child:empty) {
    border: 0;
  }

  .said {
    flex: 1 1 auto;
  }

  .says > .toggle {
    margin-inline-end: var(--space-3);
  }

  .carries,
  .said {
    margin: 0;
    padding: var(--space-1) var(--space-3);
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }

  .carries {
    flex: none;
    border-block-start: 1px solid var(--color-border);
  }

  .part:has(> .carries) + .says {
    border: 0;
  }

  .part:has(> .carries) + .says > .said {
    padding-block-start: 0;
  }

  .said {
    color: var(--color-muted);
  }

  .said.why {
    color: var(--color-warn);
  }

  .said:empty {
    padding: 0;
  }

  .trail {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-2);
    border-block-start: 1px solid var(--color-border);
  }

  .add,
  .go {
    flex: none;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .go {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
    font-weight: 600;
  }

  .add:disabled,
  .go:disabled {
    border-color: var(--color-border);
    background: var(--color-raised);
    color: var(--color-muted);
  }

  .endings {
    display: flex;
    flex: none;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-block-start: 1px solid var(--color-border);
    overflow-x: auto;
    scrollbar-width: none;
  }

  .marks {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-block-start: 1px solid var(--color-border);
  }

  .count {
    flex: 1 1 auto;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .toggle {
    min-block-size: var(--size-tap);
    min-inline-size: 64px;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: none;
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .ask {
    display: flex;
    flex: none;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3) var(--space-1);
    border-block-start: 1px solid var(--color-border);
  }

  .endings + .ask {
    border-block-start: 0;
  }

  .bar {
    display: flex;
    flex: none;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3) var(--space-3);
  }

  .bar button {
    flex: 1 1 0;
    min-inline-size: 0;
    min-block-size: 48px;
    padding: 0 var(--space-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .bar button[aria-pressed="true"] {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 14%, var(--color-surface));
  }

  .bar .does {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
    font-weight: 600;
  }

  .bar .asks-delete {
    color: var(--color-fail);
  }

  .bar button:disabled {
    border-color: var(--color-border);
    background: var(--color-raised);
    color: var(--color-muted);
  }

  @media (width < 720px) {
    .entries > :global(:first-child) {
      margin-block-start: auto;
    }
  }
</style>

<script lang="ts">
  import { tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import type { BrowsedEntry, UnopenedReason } from "../../../shared/files";
  import type { SessionId } from "../../../shared/protocol";
  import type { ShellState } from "../shell/shell-state.svelte";
  import { childOf, crumbsOf } from "./crumbs";
  import { kindWords, metaOf } from "./entry-format";
  import EntryIcon from "./EntryIcon.svelte";
  import { FileExplorerState } from "./file-explorer.svelte";
  import { FileViewerState } from "./file-viewer.svelte";
  import FileName from "./FileName.svelte";
  import FileViewer from "./FileViewer.svelte";
  import { spellFromHome, spellFromSession } from "./spelled-path";

  interface Props {
    shell: ShellState;
    open: boolean;
    onRun(line: string): void;
    onClose(): void;
    onAddWord(word: string): boolean;
  }

  let { shell, open, onRun, onClose, onAddWord }: Props = $props();

  const explorer = new FileExplorerState((sessionId, path) => shell.browse(sessionId, path));
  const viewer = new FileViewerState((sessionId, path) => shell.readFile(sessionId, path));
  const added = new SvelteSet<string>();

  const whyUnopened: Record<UnopenedReason, string> = {
    missing: "This folder is no longer there.",
    notADirectory: "This is not a folder.",
    denied: "No permission to open this folder.",
  };

  let dialog: HTMLDialogElement;
  let trail: HTMLOListElement;
  let entries: HTMLUListElement;
  let openedIn: SessionId | undefined;
  let followed: string | undefined;
  let lastRead = $state<string | undefined>();
  let pressedOutside = false;

  const sessionDirectory = $derived(shell.session?.cwd ?? "/");
  const home = $derived(shell.target?.facts?.home);
  const crumbs = $derived(crumbsOf(explorer.path, home));
  const listing = $derived(explorer.listing);
  const opened = $derived(listing.shows === "entries");
  const reading = $derived(viewer.file !== undefined);

  $effect(() => {
    if (open) untrack(openAtTheSession);
    else untrack(leave);
  });

  $effect(() => {
    if (!open) return;
    if (shell.sessionId !== openedIn) onClose();
    else if (viewer.file === undefined && sessionDirectory !== followed) untrack(followTheSession);
  });

  $effect(() => {
    if (open && crumbs.length > 0) trail.scrollLeft = trail.scrollWidth;
  });

  function openAtTheSession() {
    openedIn = shell.sessionId;
    if (openedIn === undefined) return onClose();
    if (!dialog.open) dialog.showModal();
    followed = sessionDirectory;
    lastRead = undefined;
    added.clear();
    explorer.open(openedIn, sessionDirectory);
  }

  function leave() {
    if (dialog.open) dialog.close();
    viewer.leave();
    explorer.leave();
  }

  function followTheSession() {
    if (explorer.path === followed) showTheSessionDirectory();
    else followed = sessionDirectory;
  }

  function showTheSessionDirectory() {
    followed = sessionDirectory;
    explorer.show(sessionDirectory);
  }

  function tapEntry(entry: BrowsedEntry) {
    if (entry.kind === "directory") enterFolder(entry.name);
    else openFile(entry);
  }

  function openFile(entry: BrowsedEntry) {
    if (openedIn === undefined || listing.shows !== "entries") return;
    viewer.open(openedIn, explorer.path, listing.files, entry);
  }

  async function backToTheFolder() {
    lastRead = viewer.path;
    if (!rowPaths().includes(lastRead)) explorer.drawAll();
    viewer.leave();
    await tick();
    const row = entries.querySelector<HTMLElement>(".last-read .entry");
    (row ?? entries).focus();
  }

  function rowPaths(): string[] {
    if (listing.shows !== "entries") return [];
    return listing.rows.map((entry) => childOf(explorer.path, entry.name));
  }

  function stepBack(event: Event) {
    if (viewer.file === undefined) return;
    event.preventDefault();
    void backToTheFolder();
  }

  function enterFolder(name: string) {
    explorer.enter(name);
    entries.focus({ preventScroll: true });
  }

  function addPath(path: string) {
    const word = spellFromSession(path, { directory: sessionDirectory, home });
    if (onAddWord(word)) added.add(path);
    else onClose();
  }

  function changeDirectory() {
    onRun(`cd ${spellFromHome(explorer.path, home)}`);
    onClose();
  }

  function rememberPress(event: PointerEvent) {
    pressedOutside = event.target === dialog;
  }

  function closeOnBackdrop(event: MouseEvent) {
    if (pressedOutside && event.target === dialog) onClose();
  }
</script>

<dialog
  bind:this={dialog}
  class="explorer"
  aria-label="Files"
  onclose={onClose}
  oncancel={stepBack}
  onpointerdown={rememberPress}
  onclick={closeOnBackdrop}
>
  <div class="sheet">
    <div class="browser" inert={reading} aria-hidden={reading}>
      <div class="head">
        <h2>Files</h2>
        <button
          type="button"
          class="toggle"
          aria-pressed={explorer.showsHidden}
          onclick={() => (explorer.showsHidden = !explorer.showsHidden)}
        >
          Hidden
        </button>
        <button type="button" class="close" aria-label="Close files" onclick={onClose}>✕</button>
      </div>
      <nav class="trail" aria-label="Folder">
        <button
          type="button"
          class="up"
          aria-label="Up one folder"
          disabled={explorer.path === "/"}
          onclick={() => explorer.up()}
        >
          ↑
        </button>
        <ol class="crumbs" bind:this={trail}>
          {#each crumbs as crumb, index (crumb.path)}
            <li class={{ root: crumb.path === "/" }}>
              <button
                type="button"
                class="crumb"
                aria-current={index === crumbs.length - 1 ? "true" : undefined}
                onclick={() => explorer.show(crumb.path)}
              >
                <FileName name={crumb.label} />
              </button>
            </li>
          {/each}
        </ol>
      </nav>
      <ul class="entries" aria-label="Entries" tabindex="-1" bind:this={entries}>
        {#if listing.shows === "loading"}
          {#if listing.slow}
            <li class="notice">Still asking the machine…</li>
          {/if}
        {:else if listing.shows === "failed"}
          <li class="notice">
            <span>Could not read this folder.</span>
            <button type="button" onclick={() => explorer.retry()}>Try again</button>
          </li>
        {:else if listing.shows === "unopened"}
          <li class="notice">{whyUnopened[listing.reason]}</li>
        {:else}
          {#each listing.rows as entry}
            {const path = $derived(childOf(explorer.path, entry.name))}
            <li class={["item", { "last-read": path === lastRead }]}>
              <button
                type="button"
                class="entry"
                data-kind={entry.kind}
                aria-label="{entry.name}, {kindWords(entry)}"
                onclick={() => tapEntry(entry)}
              >
                <span class="icon"><EntryIcon kind={entry.kind} /></span>
                <span class="names">
                  <span class="name"><FileName name={entry.name} /></span>
                  <span class="meta">{metaOf(entry, Date.now())}</span>
                </span>
                {#if entry.kind === "directory"}
                  <span class="chevron" aria-hidden="true">›</span>
                {/if}
              </button>
              {#if entry.kind !== "directory"}
                <button
                  type="button"
                  class="put"
                  aria-label="Add {entry.name}"
                  disabled={added.has(path)}
                  onclick={() => addPath(path)}
                >
                  {added.has(path) ? "✓" : "+"}
                </button>
              {/if}
            </li>
          {:else}
            {#if listing.hidden > 0}
              <li class="notice">
                <span>Only hidden entries here.</span>
                <button type="button" onclick={() => (explorer.showsHidden = true)}>
                  Show hidden
                </button>
              </li>
            {:else}
              <li class="notice">This folder is empty.</li>
            {/if}
          {/each}
          {#if listing.notDrawn > 0}
            <li class="notice">
              <button type="button" onclick={() => explorer.drawAll()}>
                Show all {listing.rows.length + listing.notDrawn}
              </button>
            </li>
          {/if}
          {#if listing.truncated}
            <li class="notice">
              The machine sent the first {listing.rows.length + listing.notDrawn + listing.hidden} entries.
            </li>
          {/if}
        {/if}
      </ul>
      {#if added.size > 0}
        <div class="added">
          <span role="status">
            {added.size === 1 ? "1 path added" : `${added.size} paths added`}
          </span>
          <button type="button" class="done" onclick={onClose}>Done</button>
        </div>
      {/if}
      <div class="foot">
        <button
          type="button"
          class="add"
          disabled={!opened || added.has(explorer.path)}
          onclick={() => addPath(explorer.path)}
        >
          {added.has(explorer.path) ? "✓ Added" : "Add path"}
        </button>
        <button
          type="button"
          class="go"
          disabled={!opened || added.size > 0 || explorer.path === sessionDirectory}
          onclick={changeDirectory}
        >
          cd here
        </button>
      </div>
    </div>
    {#if viewer.file}
      <FileViewer
        {viewer}
        file={viewer.file}
        added={added.has(viewer.path)}
        onAdd={() => addPath(viewer.path)}
        onBack={() => void backToTheFolder()}
        {onClose}
      />
    {/if}
  </div>
</dialog>

<style>
  .explorer {
    inset-block-end: 0;
    margin: auto auto 0;
    padding: 0;
    inline-size: min(100%, 44rem);
    max-inline-size: none;
    max-block-size: none;
    border: 0;
    background: none;
    color: var(--color-text);
  }

  .explorer::backdrop {
    background: rgb(0 0 0 / 0.45);
  }

  .sheet {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    block-size: 85dvh;
    padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    border: 1px solid var(--color-border);
    border-block-end: 0;
    border-radius: var(--radius) var(--radius) 0 0;
    background: var(--color-surface);
    overflow: hidden;
  }

  .sheet > :global(*) {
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

  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-1) 0 var(--space-3);
  }

  h2 {
    flex: 1 1 auto;
    margin: 0;
    font-size: 1em;
  }

  .toggle {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: none;
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .toggle[aria-pressed="true"] {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 14%, var(--color-surface));
    color: var(--color-text);
  }

  .close {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    border: 0;
    background: none;
  }

  .trail {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-2);
    border-block-end: 1px solid var(--color-border);
  }

  .up {
    flex: none;
    inline-size: var(--size-tap);
    block-size: var(--size-tap);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .up:disabled {
    color: var(--color-muted);
    opacity: 0.5;
  }

  .crumbs {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    overflow-x: auto;
    list-style: none;
    scrollbar-width: none;
  }

  .crumbs li {
    display: flex;
    flex: none;
    align-items: center;
  }

  .crumbs li + li::before {
    content: "/";
    color: var(--color-muted);
    font-family: var(--font-mono);
  }

  .crumbs li.root + li::before {
    content: none;
  }

  .crumb {
    min-block-size: var(--size-tap);
    min-inline-size: 32px;
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius);
    background: none;
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.875rem;
    white-space: nowrap;
  }

  .crumb:focus-visible,
  .entry:focus-visible {
    outline-offset: -2px;
  }

  .crumb[aria-current="true"] {
    color: var(--color-text);
    font-weight: 600;
  }

  .entries {
    flex: 1 1 auto;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    outline: none;
    list-style: none;
    background: var(--color-bg);
  }

  .item {
    display: flex;
    align-items: stretch;
    border-block-end: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
  }

  .item.last-read {
    box-shadow: inset 3px 0 0 var(--color-accent);
  }

  .entry {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--space-3);
    min-inline-size: 0;
    min-block-size: 52px;
    padding: var(--space-1) var(--space-3);
    border: 0;
    background: none;
    text-align: start;
  }

  .entry:active {
    background: var(--color-raised);
  }

  @media (hover: hover) {
    .entry:hover {
      background: var(--color-raised);
    }
  }

  .icon {
    display: inline-flex;
    flex: none;
    color: var(--color-muted);
  }

  .entry[data-kind="directory"] .icon {
    color: var(--color-kind-directory);
  }

  .names {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-inline-size: 0;
  }

  .name {
    color: var(--color-kind-file);
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    overflow-wrap: anywhere;
  }

  .entry[data-kind="directory"] .name {
    color: var(--color-kind-directory);
  }

  .meta {
    color: var(--color-muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .chevron {
    flex: none;
    color: var(--color-muted);
  }

  .put {
    flex: none;
    inline-size: 52px;
    border: 0;
    border-inline-start: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
    background: none;
    color: var(--color-accent);
    font-size: 1.25rem;
  }

  .put:focus-visible {
    outline-offset: -2px;
  }

  .put:disabled {
    color: var(--color-ok);
    font-size: 1rem;
  }

  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-4) var(--space-3);
    color: var(--color-muted);
    font-size: 0.875em;
  }

  .notice button {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
  }

  .added {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-1) var(--space-3);
    border-block-start: 1px solid var(--color-border);
    color: var(--color-ok);
    font-size: 0.875rem;
  }

  .done {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
  }

  .foot {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3) var(--space-3);
    border-block-start: 1px solid var(--color-border);
  }

  .add,
  .go {
    flex: 1 1 0;
    min-block-size: var(--size-tap);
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
</style>

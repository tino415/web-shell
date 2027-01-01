<script lang="ts">
  import { tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import type { BrowsedEntry, UnopenedReason } from "../../../shared/files";
  import type { BlockId } from "../../../shared/protocol";
  import { shortPath } from "../../../shared/short-path";
  import type { ShellState } from "../shell/shell-state.svelte";
  import { childOf, crumbsOf } from "./crumbs";
  import {
    EntryChange,
    type EndedChange,
    type FilesInEditor,
    type FolderOfChange,
  } from "./entry-change.svelte";
  import { kindWords, metaOf } from "./entry-format";
  import EntryIcon from "./EntryIcon.svelte";
  import EntryPanel from "./EntryPanel.svelte";
  import { FileExplorerState } from "./file-explorer.svelte";
  import { FileViewerState } from "./file-viewer.svelte";
  import FileName from "./FileName.svelte";
  import FileViewer from "./FileViewer.svelte";
  import type { FolderToOpen } from "./folder-to-open";
  import { notConnected } from "./not-connected";
  import { placesOf } from "./places";
  import { recallFolders, rememberFolder } from "./recent-folders";
  import { spellFromHome, spellFromSession } from "./spelled-path";
  import { whyUnchangeable } from "./unchangeable";

  interface Props {
    shell: ShellState;
    folder: FolderToOpen | undefined;
    filesInEditor: FilesInEditor;
    onRun(line: string): void;
    onEdit(path: string, isStillWanted: () => boolean): Promise<boolean>;
    onClose(): void;
    onAddWord(word: string): boolean;
    onShowBlock(blockId: BlockId): void;
    onChanged(): void;
  }

  let {
    shell,
    folder,
    filesInEditor,
    onRun,
    onEdit,
    onClose,
    onAddWord,
    onShowBlock,
    onChanged,
  }: Props = $props();

  const explorer = new FileExplorerState((targetId, path) => shell.browse(targetId, path));
  const viewer = new FileViewerState((targetId, path) => shell.readFile(targetId, path));
  const change = new EntryChange(
    untrack(() => shell),
    untrack(() => filesInEditor),
    showWhatChanged,
  );
  const added = new SvelteSet<string>();

  const whyUnopened: Record<UnopenedReason, string> = {
    notConnected,
    missing: "This folder is no longer there.",
    notADirectory: "This is not a folder.",
    denied: "No permission to open this folder.",
  };

  let dialog: HTMLDialogElement;
  let trail: HTMLOListElement;
  let entries: HTMLUListElement;
  let newFolder = $state<HTMLButtonElement>();
  let search = $state<HTMLInputElement>();
  let shown = $state.raw<FolderToOpen | undefined>();
  let followedSession: string | undefined;
  let followed: string | undefined;
  let marked = $state<string | undefined>();
  let said = $state("");
  let asked = $state.raw<BrowsedEntry | undefined>();
  let askedAbout = $state<string | undefined>();
  let pressedOutside = false;

  const machine = $derived(shell.targets.find((target) => target.id === shown?.targetId));
  const home = $derived(machine?.facts?.home);
  const sessionDirectory = $derived(
    shell.session !== undefined && shell.session.targetId === shown?.targetId
      ? shell.session.cwd
      : undefined,
  );
  const crumbs = $derived(crumbsOf(explorer.path, home));
  const listing = $derived(explorer.listing);
  const opened = $derived(listing.shows === "entries");
  const reading = $derived(viewer.file !== undefined);
  const panel = $derived(reading ? undefined : change.panel);
  const addedCount = $derived(
    added.size === 0 ? "" : added.size === 1 ? "1 path added" : `${added.size} paths added`,
  );
  const showsEndings = $derived(
    !explorer.showsPlaces && (explorer.endings.length > 1 || explorer.ending !== undefined),
  );
  const noFileHasTheEnding = $derived(
    explorer.endings.some(({ ending, count }) => ending === explorer.ending && count === 0),
  );
  const places = $derived(
    explorer.showsPlaces
      ? placesOf({ sessionDirectory, home, visited: recallFolders(shown?.targetId ?? "") })
      : [],
  );

  $effect(() => {
    const wanted = folder;
    untrack(() => (wanted ? openOn(wanted) : leave()));
  });

  $effect(() => {
    if (!shown?.followsSession) return;
    if (shell.sessionId !== followedSession) onClose();
    else if (viewer.file === undefined && sessionDirectory !== followed) untrack(followTheSession);
  });

  $effect(() => {
    if (shown && crumbs.length > 0) trail.scrollLeft = trail.scrollWidth;
  });

  $effect(() => {
    void explorer.ending;
    void explorer.nameFilter;
    void explorer.showsPlaces;
    entries.scrollTop = 0;
  });

  let panelWasOpen = false;
  $effect(() => {
    const isOpen = panel !== undefined;
    if (panelWasOpen && !isOpen && shown && !reading) untrack(focusAfterThePanel);
    panelWasOpen = isOpen;
  });

  function openOn(wanted: FolderToOpen) {
    if (shown) leaveTheFolder();
    shown = wanted;
    followedSession = shell.sessionId;
    if (!dialog.open) dialog.showModal();
    followed = sessionDirectory;
    marked = undefined;
    said = "";
    added.clear();
    explorer.open(wanted.targetId, wanted.path);
  }

  function leave() {
    if (dialog.open) dialog.close();
    leaveTheFolder();
    shown = undefined;
  }

  function leaveTheFolder() {
    rememberTheFolder();
    asked = undefined;
    change.putAway();
    viewer.leave();
    explorer.leave();
  }

  function rememberTheFolder() {
    if (!opened || shown === undefined || shell.status.kind === "loggedOut") return;
    rememberFolder(shown.targetId, explorer.path);
  }

  function followTheSession() {
    if (explorer.path === followed) showTheSessionDirectory();
    else followed = sessionDirectory;
  }

  function showTheSessionDirectory() {
    followed = sessionDirectory;
    if (sessionDirectory !== undefined) explorer.show(sessionDirectory);
  }

  function tapEntry(entry: BrowsedEntry) {
    if (entry.kind === "directory") enterFolder(entry.name);
    else void openFile(entry);
  }

  async function openFile(entry: BrowsedEntry) {
    if (shown === undefined || listing.shows !== "entries" || entry === asked) return;
    const [{ targetId }, folder, { files }] = [shown, explorer.path, listing];
    rememberTheFolder();
    asked = entry;
    const isStillWanted = () => asked === entry && explorer.path === folder;
    const edited =
      entry.kind === "file" && (await onEdit(childOf(folder, entry.name), isStillWanted));
    if (!edited && isStillWanted()) viewer.open(targetId, folder, files, entry);
    if (asked === entry) asked = undefined;
  }

  async function backToTheFolder() {
    marked = viewer.path;
    if (!rowPaths().includes(marked)) explorer.drawAll();
    viewer.leave();
    await tick();
    focusTheMarkedRow();
  }

  function focusTheMarkedRow() {
    const row = entries.querySelector<HTMLElement>(".marked .entry");
    (row ?? entries).focus();
  }

  function rowPaths(): string[] {
    if (listing.shows !== "entries") return [];
    return listing.rows.map((entry) => childOf(explorer.path, entry.name));
  }

  function stepBack(event: Event) {
    if (panel) change.putAway();
    else if (reading) void backToTheFolder();
    else if (explorer.showsPlaces || explorer.filtersByName) showPlainList();
    else return;
    event.preventDefault();
  }

  function showPlainList() {
    explorer.showPlainList();
    focusTheList();
  }

  async function toggleNameFilter() {
    explorer.toggleNameFilter();
    await tick();
    search?.focus();
  }

  function stopFilteringOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    showPlainList();
  }

  function closeTheKeyboard(event: SubmitEvent) {
    event.preventDefault();
    search?.blur();
  }

  function toggleEnding(ending: string) {
    explorer.ending = ending === explorer.ending ? undefined : ending;
  }

  function whatIsMissing(shownRows: number): string | undefined {
    if (noFileHasTheEnding) return `No ${explorer.ending} files here.`;
    if (shownRows > 0) return undefined;
    const kind = explorer.ending === undefined ? "name" : `${explorer.ending} name`;
    return `No ${kind} here contains “${explorer.nameFilter}”.`;
  }

  function enterFolder(name: string) {
    explorer.enter(name);
    focusTheList();
  }

  function goToPlace(path: string) {
    explorer.show(path);
    focusTheList();
  }

  function focusTheList() {
    entries.focus({ preventScroll: true });
  }

  function addPath(path: string) {
    if (sessionDirectory === undefined) return;
    const word = spellFromSession(path, { directory: sessionDirectory, home });
    if (!onAddWord(word)) return onClose();
    added.add(path);
    said = "";
    rememberTheFolder();
  }

  function askForAFolderName() {
    const folder = folderToChange();
    if (folder === undefined) return;
    marked = askedAbout = undefined;
    change.askForAFolderName(folder);
  }

  function askAbout(entry: BrowsedEntry) {
    const folder = folderToChange();
    if (folder === undefined) return;
    marked = undefined;
    askedAbout = childOf(folder.path, entry.name);
    const shellDirectories = shell.sessions
      .filter(({ targetId }) => targetId === folder.targetId)
      .map(({ cwd }) => cwd);
    change.askAbout(folder, entry, whyUnchangeable(askedAbout, { home, shellDirectories }));
  }

  function folderToChange(): FolderOfChange | undefined {
    const { sessionId } = shell;
    if (shown === undefined || sessionId === undefined) return undefined;
    const { path, entries, showsHidden } = explorer;
    return { targetId: shown.targetId, sessionId, path, entries, showsHidden };
  }

  async function showWhatChanged({ folder, says, changedName }: EndedChange) {
    said = says;
    onChanged();
    if (!isShown(folder)) return;
    await explorer.readAgain();
    if (changedName === undefined || !isShown(folder)) return;
    if (change.panel !== undefined) explorer.reveal(changedName);
    marked = childOf(folder.path, changedName);
  }

  function isShown({ targetId, path }: EndedChange["folder"]): boolean {
    return shown?.targetId === targetId && explorer.path === path;
  }

  function focusAfterThePanel() {
    const dots = entries.querySelector<HTMLElement>(".asked-about .more");
    if (marked !== undefined) focusTheMarkedRow();
    else if (dots) dots.focus({ preventScroll: true });
    else if (askedAbout === undefined && newFolder) newFolder.focus({ preventScroll: true });
    else focusTheList();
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

{#snippet done()}
  <button type="button" class="go" aria-label="Done" onclick={onClose}>
    Done<small>{addedCount}</small>
  </button>
{/snippet}

<dialog
  bind:this={dialog}
  class="explorer"
  aria-label="Files"
  onclose={onClose}
  oncancel={stepBack}
  onpointerdown={rememberPress}
  onclick={closeOnBackdrop}
>
  <div class={["sheet", { filtering: explorer.filtersByName }]}>
    <div
      class="browser"
      inert={reading || panel !== undefined}
      aria-hidden={reading || panel !== undefined}
    >
      <div class="head">
        <h2>Files</h2>
        <button
          type="button"
          class="toggle magnifier"
          aria-label="Filter by name"
          aria-pressed={explorer.filtersByName}
          onclick={toggleNameFilter}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path
              d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z M15.5 15.5 20 20"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>
        </button>
        <button
          type="button"
          class="toggle"
          aria-pressed={explorer.showsPlaces}
          onclick={() => explorer.togglePlaces()}
        >
          Places
        </button>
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
      {#if showsEndings}
        <div class="endings" role="group" aria-label="Files ending in">
          {#each explorer.endings as { ending, count } (ending)}
            <button
              type="button"
              class="ending"
              aria-pressed={ending === explorer.ending}
              onclick={() => toggleEnding(ending)}
            >
              {opened ? `${ending} ${count}` : ending}
            </button>
          {/each}
        </div>
      {/if}
      <ul
        class="entries"
        aria-label={explorer.showsPlaces ? "Places" : "Entries"}
        tabindex="-1"
        bind:this={entries}
      >
        {#if explorer.showsPlaces}
          {#each places as { label, path } (label + path)}
            <li class="item">
              <button
                type="button"
                class="entry"
                data-kind="directory"
                onclick={() => goToPlace(path)}
              >
                <span class="icon"><EntryIcon kind="directory" /></span>
                <span class="names">
                  <span class="name"><FileName name={label} /></span>
                  <span class="meta">{shortPath(path, home, 48)}</span>
                </span>
                <span class="chevron" aria-hidden="true">›</span>
              </button>
            </li>
          {/each}
        {:else if listing.shows === "loading"}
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
            <li
              class={[
                "item",
                { marked: path === marked, "asked-about": path === askedAbout, lit: panel },
              ]}
            >
              <button
                type="button"
                class="entry"
                data-kind={entry.kind}
                aria-busy={entry === asked}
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
              {#if entry.kind !== "directory" && sessionDirectory !== undefined}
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
              {#if sessionDirectory !== undefined}
                <button
                  type="button"
                  class="more"
                  aria-label="More for {entry.name}"
                  onclick={() => askAbout(entry)}
                >
                  ⋯
                </button>
              {/if}
            </li>
          {/each}
          {#if listing.received === 0}
            <li class="notice">This folder is empty.</li>
          {:else if listing.received === listing.hidden}
            <li class="notice">
              <span>Only hidden entries here.</span>
              <button type="button" onclick={() => (explorer.showsHidden = true)}>
                Show hidden
              </button>
            </li>
          {:else}
            {const nothing = $derived(whatIsMissing(listing.rows.length))}
            {#if nothing}
              <li class="notice">
                <span>{nothing}</span>
                {#if explorer.ending !== undefined}
                  <button type="button" onclick={() => (explorer.ending = undefined)}>
                    Show all files
                  </button>
                {/if}
              </li>
            {/if}
          {/if}
          {#if listing.notDrawn > 0}
            <li class="notice">
              <button type="button" onclick={() => explorer.drawAll()}>
                Show all {listing.rows.length + listing.notDrawn}
              </button>
            </li>
          {/if}
          {#if listing.truncated}
            <li class="notice">
              The machine sent the first {listing.received} entries.
            </li>
          {/if}
        {/if}
      </ul>
      {#if explorer.filtersByName}
        <form class="ask" onsubmit={closeTheKeyboard}>
          <input
            bind:this={search}
            bind:value={explorer.nameFilter}
            class="search"
            type="search"
            aria-label="Part of a name"
            placeholder="Part of a name"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            enterkeyhint="search"
            onkeydown={stopFilteringOnEscape}
          />
          <button type="button" class="close" aria-label="Stop filtering" onclick={showPlainList}>
            ✕
          </button>
          {#if added.size > 0}
            {@render done()}
          {/if}
        </form>
      {:else if sessionDirectory !== undefined}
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
            bind:this={newFolder}
            type="button"
            class="add"
            disabled={!opened}
            onclick={askForAFolderName}
          >
            New folder
          </button>
          {#if added.size > 0}
            {@render done()}
          {:else}
            <button
              type="button"
              class="go"
              disabled={!opened || explorer.path === sessionDirectory}
              onclick={changeDirectory}
            >
              cd here
            </button>
          {/if}
        </div>
      {/if}
    </div>
    {#if viewer.file}
      <FileViewer
        {viewer}
        file={viewer.file}
        added={added.has(viewer.path)}
        onAdd={sessionDirectory === undefined ? undefined : () => addPath(viewer.path)}
        onBack={() => void backToTheFolder()}
        {onClose}
      />
    {/if}
    {#if panel}
      <EntryPanel {change} {panel} {home} {onShowBlock} />
    {/if}
    <span class="announced" role="status">{said || addedCount}</span>
  </div>
</dialog>

<style>
  .explorer[open] {
    inset-block: var(--viewport-top, 0px) auto;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    block-size: var(--viewport-height, 100dvh);
    container-type: size;
    margin: 0 auto;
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
    block-size: 85%;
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

  .announced {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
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

  .toggle[aria-pressed="true"],
  .ending[aria-pressed="true"] {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 14%, var(--color-surface));
    color: var(--color-text);
  }

  .magnifier {
    display: grid;
    place-items: center;
    inline-size: var(--size-tap);
    padding: 0;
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

  .endings {
    display: flex;
    flex: none;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-block-end: 1px solid var(--color-border);
    overflow-x: auto;
    scrollbar-width: none;
  }

  .ending {
    flex: none;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: none;
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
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

  .item.asked-about.lit {
    background: color-mix(in srgb, var(--color-accent) 12%, var(--color-bg));
  }

  .item.marked {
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

  .entry[aria-busy="true"] {
    opacity: 0.5;
    transition: opacity 0.2s 0.3s;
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

  .put,
  .more {
    flex: none;
    border: 0;
    border-inline-start: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
    background: none;
    font-size: 1.25rem;
  }

  .put {
    inline-size: 52px;
    color: var(--color-accent);
  }

  .more {
    inline-size: var(--size-tap);
    color: var(--color-muted);
  }

  .put:focus-visible,
  .more:focus-visible {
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

  .ask {
    display: flex;
    flex: none;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3) var(--space-3);
    border-block-start: 1px solid var(--color-border);
  }

  .search {
    box-sizing: border-box;
    flex: 1 1 auto;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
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
    padding: 0 var(--space-1);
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

  .ask .go {
    flex: none;
    padding-inline: var(--space-3);
  }

  .go small {
    display: block;
    font-size: 0.6875rem;
    font-weight: 400;
  }

  .add:disabled,
  .go:disabled {
    border-color: var(--color-border);
    background: var(--color-raised);
    color: var(--color-muted);
  }

  @container (max-height: 36rem) {
    .sheet.filtering,
    .sheet:has(:global(.naming)) {
      block-size: 100%;
    }

    .sheet.filtering .head,
    .sheet.filtering .trail {
      display: none;
    }
  }

  @media (width < 720px) {
    .entries {
      display: flex;
      flex-direction: column;
    }

    .entries > :global(*) {
      flex: none;
    }

    .entries > :global(:first-child) {
      margin-block-start: auto;
    }

    .trail,
    .endings {
      order: 1;
      border-block-end: 0;
      border-block-start: 1px solid var(--color-border);
    }

    .head {
      order: 2;
      padding-block: 0;
    }

    .ask,
    .foot {
      order: 3;
    }
  }
</style>

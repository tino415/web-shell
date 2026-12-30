<script lang="ts">
  import type { BrowsedEntry } from "../../../shared/files";
  import type { BlockId } from "../../../shared/protocol";
  import { abbreviateHome } from "../machine/paths";
  import type { ChangePanel, EntryChange } from "./entry-change.svelte";
  import { thingToDelete, whatGoes, whatHappensInTheEditor } from "./delete-question";
  import { holdsWords, kindWords, metaOf } from "./entry-format";
  import FileName from "./FileName.svelte";
  import { nameInAField } from "./new-name";

  interface Props {
    change: EntryChange;
    panel: ChangePanel;
    home: string | undefined;
    onShowBlock(blockId: BlockId): void;
  }

  let { change, panel, home, onShowBlock }: Props = $props();

  const id = $props.id();
  const { usable, why } = $derived(change.nameCheck);

  function shownPath(path: string): string {
    return home === undefined ? path : abbreviateHome(path, home);
  }

  function aboutEntry(entry: BrowsedEntry): string {
    const meta = metaOf({ ...entry, isLink: false }, Date.now());
    return [kindWords(entry), meta].filter(Boolean).join(" · ");
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    void change.submitName();
  }

  function takeFocus(element: HTMLElement) {
    element.focus({ preventScroll: true });
  }

  function takeFocusOnTheName(field: HTMLInputElement) {
    takeFocus(field);
    const renamesAFolder = panel.shows === "name" && panel.renames?.kind === "directory";
    const ending = renamesAFolder ? -1 : field.value.lastIndexOf(".");
    field.setSelectionRange(0, ending > 0 ? ending : field.value.length);
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onclick={() => change.putAway()}></div>
<section class="panel" role="group" aria-labelledby="{id}-title">
  {#if panel.shows === "actions"}
    {const { entry, whyNot } = $derived(panel)}
    <div class="about">
      <div class="words">
        <h3 id="{id}-title"><code><FileName name={entry.name} /></code></h3>
        <div class="meta">{aboutEntry(entry)}</div>
      </div>
      <button
        type="button"
        class="close"
        aria-label="Close"
        onclick={() => change.putAway()}
        {@attach whyNot !== undefined && takeFocus}
      >
        ✕
      </button>
    </div>
    {#if whyNot !== undefined}
      <p class="why">{whyNot}</p>
    {/if}
    <div class="choices">
      <button
        type="button"
        disabled={whyNot !== undefined}
        onclick={() => change.askForANewName()}
        {@attach whyNot === undefined && takeFocus}
      >
        Rename
      </button>
      <button
        type="button"
        class="asks-delete"
        disabled={whyNot !== undefined}
        onclick={() => change.askWhetherToDelete()}
      >
        Delete…
      </button>
    </div>
  {:else if panel.shows === "name"}
    {const oldName = $derived(panel.renames?.name)}
    <div>
      <h3 id="{id}-title">
        {#if oldName === undefined}
          New folder
        {:else}
          Rename <code><FileName name={oldName} /></code>
        {/if}
      </h3>
      <div class="where">in <FileName name={shownPath(panel.folder.path)} /></div>
      {#if oldName !== undefined && nameInAField(oldName) !== oldName}
        <p class="calm">A line break in the old name shows as a space here. Rename drops it.</p>
      {/if}
    </div>
    <form class="naming" onsubmit={submit}>
      <input
        bind:value={change.typed}
        class="new-name"
        aria-label={oldName === undefined ? "Name of the folder" : "New name"}
        aria-describedby="{id}-why"
        autocapitalize="off"
        autocomplete="off"
        autocorrect="off"
        spellcheck="false"
        enterkeyhint="done"
        readonly={change.isLooking}
        {@attach takeFocusOnTheName}
      />
      <p class="why" id="{id}-why" aria-live="polite">{why}</p>
      <div class="choices">
        <button type="button" onclick={() => change.putAway()}>Cancel</button>
        <button type="submit" class="does" disabled={!usable || change.isLooking}>
          {oldName === undefined ? "Make folder" : "Rename"}
        </button>
      </div>
    </form>
  {:else if panel.shows === "question"}
    {const { entry, holds, open } = $derived(panel)}
    {const inTheEditor = $derived(whatHappensInTheEditor(entry, open ?? []))}
    <div>
      <h3 id="{id}-title">
        Delete the {thingToDelete(entry)} <code><FileName name={entry.name} /></code>?
      </h3>
      <div class="where"><FileName name={shownPath(panel.path)} /></div>
    </div>
    <p class={["holds", { calm: holds === "counting" }]} aria-live="polite">
      {#if holds === "counting"}
        Counting what is in it…
      {:else}
        {holds === undefined ? whatGoes(entry, Date.now()) : holdsWords(holds)}
      {/if}
    </p>
    {#if inTheEditor}
      <p>{inTheEditor}</p>
    {/if}
    <p class="calm">There is no undo.</p>
    <div class="choices">
      <button
        type="button"
        class="deletes"
        disabled={!change.isQuestionComplete || change.isLooking}
        onclick={() => void change.confirmDelete()}
      >
        Delete {thingToDelete(entry)}
      </button>
      <button type="button" onclick={() => change.putAway()} {@attach takeFocus}>Keep it</button>
    </div>
  {:else if panel.shows === "running"}
    <h3 id="{id}-title" tabindex="-1" {@attach takeFocus}>
      {#if panel.isSlow}
        Still {panel.doing.toLowerCase()} <code><FileName name={panel.name} /></code>.
      {:else}
        {panel.doing} <code><FileName name={panel.name} /></code>…
      {/if}
    </h3>
    {#if panel.isSlow}
      {const { blockId } = $derived(panel)}
      <p class="calm">It runs in the shell and goes on when you close Files.</p>
      <div class="choices">
        {#if blockId !== undefined}
          <button type="button" onclick={() => onShowBlock(blockId)}>Show it</button>
        {/if}
        <button type="button" onclick={() => change.putAway()}>Close</button>
      </div>
    {/if}
  {:else}
    {const { blockId } = $derived(panel)}
    <h3 id="{id}-title"><FileName name={panel.heading} /></h3>
    <p>{panel.why}</p>
    <div class="choices">
      {#if blockId !== undefined}
        <button type="button" onclick={() => onShowBlock(blockId)}>Show it</button>
      {/if}
      <button type="button" onclick={() => change.putAway()} {@attach takeFocus}>Close</button>
    </div>
  {/if}
</section>

<style>
  .scrim {
    background: rgb(0 0 0 / 0.45);
  }

  .panel {
    display: flex;
    flex-direction: column;
    align-self: end;
    gap: var(--space-3);
    max-block-size: 100%;
    padding: var(--space-3);
    border-block-start: 1px solid var(--color-border);
    border-radius: var(--radius) var(--radius) 0 0;
    background: var(--color-surface);
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  h3 {
    margin: 0;
    outline: none;
    font-size: 1em;
    overflow-wrap: anywhere;
  }

  code {
    font-family: var(--font-mono);
    font-size: 0.9375rem;
  }

  .about {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
  }

  .words {
    flex: 1 1 auto;
    min-inline-size: 0;
  }

  .meta {
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .close {
    flex: none;
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    margin: calc(-1 * var(--space-2)) calc(-1 * var(--space-2)) 0 0;
    border: 0;
    background: none;
  }

  .where {
    color: var(--color-muted);
    font: 0.8125rem/1.4 var(--font-mono);
    overflow-wrap: anywhere;
  }

  p {
    margin: 0;
    font-size: 0.9375rem;
  }

  .why {
    min-block-size: 1.35em;
    color: var(--color-warn);
    font-size: 0.875rem;
    overflow-wrap: anywhere;
  }

  .holds {
    font-variant-numeric: tabular-nums;
  }

  .calm {
    color: var(--color-muted);
  }

  button {
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:disabled {
    cursor: default;
  }

  .choices {
    position: sticky;
    inset-block-end: 0;
    display: flex;
    gap: var(--space-2);
  }

  .choices button {
    flex: 1 1 0;
    min-block-size: 48px;
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .choices .does {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
    font-weight: 600;
  }

  .choices .asks-delete {
    color: var(--color-fail);
  }

  .choices .deletes {
    border-color: var(--color-fail);
    background: var(--color-fail);
    color: var(--color-on-accent);
    font-weight: 600;
  }

  .choices button:disabled {
    border-color: var(--color-border);
    background: var(--color-raised);
    color: var(--color-muted);
  }

  .naming {
    display: grid;
    gap: var(--space-2);
  }

  .naming .choices {
    position: static;
  }

  .new-name {
    box-sizing: border-box;
    inline-size: 100%;
    min-block-size: 48px;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
  }

  @container (min-width: 34rem) {
    .naming {
      grid-template-columns: minmax(0, 1fr) 16rem;
    }

    .naming .why {
      grid-row: 2;
      grid-column: 1 / -1;
    }
  }

  @container (max-height: 14rem) {
    .panel:has(.naming) {
      gap: var(--space-1);
      padding-block: var(--space-2);
    }

    .panel:has(.naming) .where {
      display: none;
    }
  }
</style>

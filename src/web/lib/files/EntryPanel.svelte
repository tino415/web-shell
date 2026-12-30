<script lang="ts">
  import type { BlockId } from "../../../shared/protocol";
  import { abbreviateHome } from "../machine/paths";
  import type { ChangePanel, EntryChange } from "./entry-change.svelte";
  import FileName from "./FileName.svelte";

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

  function submit(event: SubmitEvent) {
    event.preventDefault();
    void change.submitName();
  }

  function takeFocus(element: HTMLElement) {
    element.focus({ preventScroll: true });
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onclick={() => change.putAway()}></div>
<section class="panel" role="group" aria-labelledby="{id}-title">
  {#if panel.shows === "name"}
    <div>
      <h3 id="{id}-title">New folder</h3>
      <div class="where">in <FileName name={shownPath(panel.folder.path)} /></div>
    </div>
    <form class="naming" onsubmit={submit}>
      <input
        bind:value={change.typed}
        class="new-name"
        aria-label="Name of the folder"
        aria-describedby="{id}-why"
        autocapitalize="off"
        autocomplete="off"
        autocorrect="off"
        spellcheck="false"
        enterkeyhint="done"
        readonly={change.isLooking}
        {@attach takeFocus}
      />
      <p class="why" id="{id}-why" aria-live="polite">{why}</p>
      <div class="choices">
        <button type="button" onclick={() => change.putAway()}>Cancel</button>
        <button type="submit" class="does" disabled={!usable || change.isLooking}>
          Make folder
        </button>
      </div>
    </form>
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

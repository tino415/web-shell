<script lang="ts">
  import { shortPath } from "../paths/short-path";
  import type { ComposerState } from "./composer-state.svelte";
  import ModeSwitch from "./ModeSwitch.svelte";
  import RunButton from "./RunButton.svelte";
  import { keyAction } from "./type-keys";

  let { composer, cwd, home }: { composer: ComposerState; cwd: string; home: string | undefined } =
    $props();

  const menuId = $props.id();
  const optionId = (index: number) => `${menuId}-${index}`;
  const shownInMenu = 100;
  const mostRows = 5;
  const rows = $derived(Math.min(composer.line.split("\n").length, mostRows));
  let field: HTMLTextAreaElement;

  $effect(() => {
    const cursor = composer.cursor;
    if (field.value === composer.line && field.selectionStart !== cursor) {
      field.setSelectionRange(cursor, cursor);
    }
  });

  $effect(() => {
    if (!composer.history.isOpen) field.focus();
  });

  $effect(() => {
    if (composer.tabIndex >= 0) {
      document.getElementById(optionId(composer.tabIndex))?.scrollIntoView({ block: "nearest" });
    }
  });

  function typed(event: Event & { currentTarget: HTMLTextAreaElement }) {
    const field = event.currentTarget;
    if (event instanceof InputEvent && event.inputType === "insertFromPaste") {
      dropLineBreaksBeforeCaret(field);
    }
    composer.typed(field.value, field.selectionStart);
  }

  function dropLineBreaksBeforeCaret(field: HTMLTextAreaElement) {
    const caret = field.selectionStart;
    const kept = field.value.slice(0, caret).replace(/\n+$/, "");
    field.setRangeText("", kept.length, caret, "end");
  }

  function moved(event: Event & { currentTarget: HTMLTextAreaElement }) {
    composer.moveCursor(event.currentTarget.selectionStart);
  }

  function pressed(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
    const action = keyAction(event, event.currentTarget);
    if (action === null) return;
    event.preventDefault();
    if (action === "complete") void composer.tab(1);
    if (action === "complete-back") void composer.tab(-1);
    if (action === "run") composer.run();
    if (action === "older") void composer.historyOlder();
    if (action === "newer") void composer.historyNewer();
    if (action === "close-menu") composer.closeMenu();
    if (action === "search-history") composer.openHistory();
  }
</script>

<div class="type">
  {#if composer.menuOpen}
    <div class="menu" id={menuId} role="listbox" aria-label="Suggestions">
      {#each composer.menu.slice(0, shownInMenu) as candidate, index (candidate.kind + candidate.insertText)}
        <button
          type="button"
          id={optionId(index)}
          role="option"
          tabindex="-1"
          class="option"
          data-kind={candidate.kind}
          aria-selected={index === composer.tabIndex}
          onmousedown={(event) => event.preventDefault()}
          onclick={() => composer.choose(candidate)}
        >
          <span class="label">{candidate.label}</span>
          {#if candidate.description}
            <span class="description">{candidate.description}</span>
          {/if}
          <span class="kind">{candidate.kind}</span>
        </button>
      {/each}
    </div>
  {/if}
  <div class="row">
    <label class="cwd" for="{menuId}-field" title={cwd}>{shortPath(cwd, home, 40)} $</label>
    <textarea
      bind:this={field}
      id="{menuId}-field"
      class="field"
      {rows}
      wrap="off"
      role="combobox"
      aria-label="Command line"
      aria-expanded={composer.menuOpen}
      aria-controls={menuId}
      aria-autocomplete="list"
      aria-activedescendant={composer.menuOpen && composer.tabIndex >= 0
        ? optionId(composer.tabIndex)
        : undefined}
      autocapitalize="off"
      autocomplete="off"
      spellcheck="false"
      enterkeyhint="go"
      value={composer.line}
      oninput={typed}
      onclick={moved}
      onblur={moved}
      onkeydown={pressed}
      onkeyup={moved}></textarea>
    <div class="buttons">
      <ModeSwitch {composer} />
      <button
        type="button"
        class="history"
        aria-label="History"
        title="History (Ctrl-R)"
        onclick={() => composer.openHistory()}
      >
        <span aria-hidden="true">↺</span>
      </button>
      <RunButton {composer} />
    </div>
  </div>
</div>

<style>
  .type {
    position: relative;
  }

  .row {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
  }

  .cwd {
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.875em;
    white-space: nowrap;
  }

  .field {
    --row-size: 1.5em;
    flex: 1 1 8rem;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    max-block-size: calc(0.2 * var(--viewport-height, 100dvh));
    box-sizing: border-box;
    padding: calc((var(--size-tap) - var(--row-size)) / 2 - 1px) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
    line-height: var(--row-size);
    resize: none;
    scrollbar-width: none;
  }

  .field:focus {
    border-color: var(--color-accent);
    outline: none;
  }

  .buttons {
    display: flex;
    gap: var(--space-2);
  }

  .buttons :global(.run) {
    flex: 0 0 auto;
  }

  .history {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .menu {
    position: absolute;
    inset-block-end: 100%;
    inset-inline-start: var(--space-3);
    z-index: 2;
    box-sizing: border-box;
    inline-size: min(36rem, calc(100% - 2 * var(--space-3)));
    max-block-size: min(50dvh, 24rem);
    margin: 0 0 var(--space-1);
    padding: var(--space-1) 0;
    overflow-y: auto;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    box-shadow: 0 8px 24px color-mix(in srgb, var(--color-bg) 70%, transparent);
    list-style: none;
  }

  .option {
    --kind-color: var(--color-text);
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    box-sizing: border-box;
    inline-size: 100%;
    padding: var(--space-1) var(--space-3);
    border: 0;
    background: none;
    text-align: start;
    cursor: pointer;
  }

  .option[aria-selected="true"],
  .option:hover {
    background: var(--color-raised);
  }

  .option[aria-selected="true"] {
    box-shadow: inset 3px 0 0 var(--color-accent);
  }

  .option[data-kind="subcommand"] {
    --kind-color: var(--color-kind-subcommand);
  }
  .option[data-kind="command"] {
    --kind-color: var(--color-kind-command);
  }
  .option[data-kind="flag"] {
    --kind-color: var(--color-kind-flag);
  }
  .option[data-kind="directory"] {
    --kind-color: var(--color-kind-directory);
  }
  .option[data-kind="file"] {
    --kind-color: var(--color-kind-file);
  }
  .option[data-kind="variable"] {
    --kind-color: var(--color-kind-variable);
  }
  .option[data-kind="host"] {
    --kind-color: var(--color-kind-host);
  }
  .option[data-kind="value"] {
    --kind-color: var(--color-kind-value);
  }

  .label {
    flex: none;
    color: var(--kind-color);
    font-family: var(--font-mono);
  }

  .description {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    color: var(--color-muted);
    font-size: 0.875em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .kind {
    flex: none;
    margin-inline-start: auto;
    color: var(--color-muted);
    font-size: 0.75em;
  }

  @media (max-width: 640px), (pointer: coarse) {
    .menu {
      position: static;
      display: flex;
      gap: var(--space-2);
      inline-size: auto;
      max-block-size: none;
      margin: 0;
      padding: var(--space-2) var(--space-3) 0;
      overflow-x: auto;
      overflow-y: hidden;
      border: 0;
      border-radius: 0;
      background: none;
      box-shadow: none;
      scrollbar-width: none;
    }

    .option {
      flex: none;
      inline-size: auto;
      align-items: center;
      min-block-size: var(--size-tap);
      padding: 0 var(--space-3);
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      background: var(--color-raised);
    }

    .description,
    .kind {
      display: none;
    }

    .cwd {
      display: none;
    }
  }
</style>

<script lang="ts">
  import { untrack } from "svelte";
  import type { ComposerState } from "./composer-state.svelte";
  import { focusOnMount } from "./prompt";

  let { composer }: { composer: ComposerState } = $props();
  const startedAs = untrack(() => composer.literalInitial);
  let text = $state(startedAs);

  $effect(() => composer.whileEditing(settle));

  function settle() {
    if (text === "" || text === startedAs) composer.closeLiteral();
    else composer.addLiteralWord(text);
  }

  function add(event: SubmitEvent) {
    event.preventDefault();
    composer.addLiteralWord(text);
  }

  function cancelOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape") composer.closeLiteral();
  }
</script>

<form class="literal" aria-label="Text for one argument" onsubmit={add}>
  <input
    class="field"
    type="text"
    aria-label="Text"
    placeholder="Commit message, pattern…"
    autocapitalize="off"
    autocomplete="off"
    spellcheck="false"
    enterkeyhint="done"
    bind:value={text}
    onkeydown={cancelOnEscape}
    {@attach focusOnMount}
  />
  <button type="submit" class="add">Add</button>
  <button type="button" class="cancel" onclick={() => composer.closeLiteral()}>Cancel</button>
</form>

<style>
  .literal {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .field {
    flex: 1 1 10rem;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    box-sizing: border-box;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
  }

  .add,
  .cancel {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }

  .add {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
  }
</style>

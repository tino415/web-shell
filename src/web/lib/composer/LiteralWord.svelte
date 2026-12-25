<script lang="ts">
  import { untrack } from "svelte";
  import ArgumentField from "./ArgumentField.svelte";
  import type { ComposerState } from "./composer-state.svelte";

  let { composer }: { composer: ComposerState } = $props();
  const startedAs = untrack(() => composer.literalInitial);
  let text = $state(startedAs);

  $effect(() => composer.whileEditing(settle));

  function settle() {
    if (text === "" || text === startedAs) composer.closeLiteral();
    else composer.addLiteralWord(text);
  }

  function add() {
    composer.addLiteralWord(text);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    add();
  }
</script>

<form class="literal" aria-label="Text for one argument" onsubmit={submit}>
  <ArgumentField
    bind:text
    label="Text"
    placeholder="Commit message, pattern…"
    onDone={add}
    onCancel={() => composer.closeLiteral()}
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

<script lang="ts">
  import type { Editor } from "../kernel/contract";

  interface Props {
    editor: Editor;
  }

  let { editor }: Props = $props();

  const entries = [
    { label: "Open a file", command: "find-file" },
    { label: "Open a folder", command: "open-directory" },
    { label: "Terminal", command: "terminal" },
    { label: "Scratch", command: "scratch-buffer" },
    { label: "Run a command", command: "execute-extended-command" },
  ];
</script>

<div class="start" data-testid="start-screen">
  <h1 class="name"><img src="/icon.svg" alt="" width="32" height="32" /> pwamacs</h1>
  <div class="entries">
    {#each entries as entry (entry.command)}
      <button
        type="button"
        class="entry"
        data-command={entry.command}
        onclick={() => void editor.runCommand(entry.command)}
      >
        {entry.label}
      </button>
    {/each}
  </div>
</div>

<style>
  .start {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    padding: var(--space-4);
    overflow: auto;
  }

  .name {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-size: 1.5rem;
  }

  .entries {
    display: grid;
    gap: var(--space-2);
    inline-size: min(20rem, 100%);
  }

  .entry {
    min-block-size: calc(var(--size-tap) * 1.25);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    font-size: 1.0625rem;
    cursor: pointer;
  }
</style>

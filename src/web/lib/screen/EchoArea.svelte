<script lang="ts">
  import type { Editor } from "../kernel/contract";
  import { formatKeySequence } from "../kernel/keys";

  interface Props {
    editor: Editor;
  }

  let { editor }: Props = $props();

  const pending = $derived(editor.keys.pending);
  const text = $derived(pending.length > 0 ? `${formatKeySequence(pending)}-` : editor.echo);
</script>

<button
  type="button"
  class="echo"
  data-testid="echo-area"
  title="Messages"
  onclick={() => void editor.runCommand("view-messages", undefined, "button")}
>
  <span class="text" aria-live="polite">{text}</span>
</button>

<style>
  .echo {
    display: block;
    inline-size: 100%;
    min-block-size: 1.75rem;
    padding: var(--space-1) var(--space-3);
    border: none;
    border-block-start: 1px solid var(--color-border);
    background: var(--color-bg);
    color: var(--color-muted);
    font: inherit;
    font-size: 0.8125rem;
    text-align: start;
    cursor: pointer;
  }

  .text {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>

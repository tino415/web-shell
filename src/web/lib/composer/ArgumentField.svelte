<script lang="ts">
  import { focusOnMount } from "./prompt";
  import { dropLastPastedBreak, rowsFor } from "./several-rows";

  interface Props {
    text: string;
    label: string;
    placeholder?: string;
    onDone(): void;
    onCancel(): void;
  }

  let { text = $bindable(), label, placeholder, onDone, onCancel }: Props = $props();

  function write(event: Event & { currentTarget: HTMLTextAreaElement }) {
    dropLastPastedBreak(event);
    text = event.currentTarget.value;
  }

  function pressed(event: KeyboardEvent) {
    if (event.key === "Escape") onCancel();
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    onDone();
  }
</script>

<textarea
  class="field"
  rows={rowsFor(text)}
  wrap="off"
  aria-label={label}
  {placeholder}
  autocapitalize="off"
  autocomplete="off"
  spellcheck="false"
  enterkeyhint="done"
  value={text}
  oninput={write}
  onkeydown={pressed}
  {@attach focusOnMount}></textarea>

<style>
  .field {
    --row-size: 1.5em;
    flex: 1 1 10rem;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    max-block-size: calc(0.2 * var(--viewport-height, 100dvh));
    box-sizing: border-box;
    padding: calc((var(--size-tap) - var(--row-size)) / 2 - 1px) var(--space-3);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1em;
    line-height: var(--row-size);
    resize: none;
    scrollbar-width: none;
  }
</style>

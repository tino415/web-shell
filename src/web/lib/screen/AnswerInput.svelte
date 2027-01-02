<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  interface Props extends HTMLInputAttributes {
    value: string;
    input?: HTMLInputElement;
    onType(text: string): void;
  }

  let { value, input = $bindable(), onType, ...attributes }: Props = $props();
  let typed: string | undefined;

  $effect(() => {
    if (input && value !== typed) input.scrollLeft = input.scrollWidth;
  });

  function type(text: string) {
    typed = text;
    onType(text);
  }
</script>

<input
  {...attributes}
  bind:this={input}
  class="input"
  type="text"
  {value}
  autocapitalize="off"
  autocomplete="off"
  spellcheck="false"
  {...{ autocorrect: "off" }}
  enterkeyhint="go"
  oninput={(event) => type(event.currentTarget.value)}
/>

<style>
  .input {
    flex: 1 1 50%;
    inline-size: 100%;
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1rem;
  }

  .input:focus {
    outline: 2px solid var(--color-accent);
    outline-offset: -1px;
  }

  .input[aria-invalid="true"] {
    border-color: var(--color-fail);
  }

  .input::placeholder {
    color: var(--color-muted);
    font-family: var(--font-ui);
  }
</style>

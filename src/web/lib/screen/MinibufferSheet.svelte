<script lang="ts">
  import { onMount } from "svelte";
  import type { ActiveMinibuffer, Editor } from "../kernel/contract";
  import { keepFocus } from "./keep-focus";

  interface Props {
    editor: Editor;
    active: ActiveMinibuffer;
  }

  let { editor, active }: Props = $props();

  let input: HTMLInputElement | undefined = $state();
  let list: HTMLElement | undefined = $state();
  let typed: string | undefined;
  const value = $derived(active.input);

  onMount(() => input?.focus());

  $effect(() => {
    const row = list?.querySelectorAll<HTMLElement>(".candidate")[active.selected];
    row?.scrollIntoView?.({ block: "nearest" });
  });

  $effect(() => {
    if (input && value !== typed) input.scrollLeft = input.scrollWidth;
  });

  function type(text: string) {
    typed = text;
    editor.minibuffer.setInput(text);
  }
</script>

<section class="sheet" data-testid="minibuffer" aria-label={active.prompt}>
  <label class="prompt-line">
    <span class="prompt">{active.prompt}</span>
    <input
      bind:this={input}
      class="input"
      data-testid="minibuffer-input"
      type="text"
      {value}
      autocapitalize="off"
      autocomplete="off"
      spellcheck="false"
      {...{ autocorrect: "off" }}
      enterkeyhint="go"
      oninput={(event) => type(event.currentTarget.value)}
    />
  </label>
  {#if active.candidates.length > 0}
    <ul class="candidates" bind:this={list} role="listbox" aria-label="Candidates">
      {#each active.candidates as candidate, index (index)}
        <li
          class="candidate"
          role="option"
          aria-selected={index === active.selected}
          onpointerdown={keepFocus}
          onclick={() => editor.minibuffer.pick(candidate)}
          onkeydown={() => undefined}
        >
          <span class="value">{candidate.label ?? candidate.value}</span>
          {#if candidate.detail}
            <span class="detail">{candidate.detail}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <div class="actions">
    <button
      type="button"
      class="action"
      data-testid="minibuffer-quit"
      onpointerdown={keepFocus}
      onclick={() => editor.minibuffer.quit()}
    >
      Cancel
    </button>
    <button
      type="button"
      class="action ok"
      data-testid="minibuffer-accept"
      onpointerdown={keepFocus}
      onclick={() => editor.minibuffer.accept()}
    >
      OK
    </button>
  </div>
</section>

<style>
  .sheet {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    max-block-size: 100%;
    background: var(--color-surface);
    border-block-start: 1px solid var(--color-border);
  }

  .prompt-line {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    padding: var(--space-1) var(--space-3);
  }

  .prompt {
    color: var(--color-muted);
    overflow-wrap: anywhere;
  }

  .input {
    flex: 1 1 50%;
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

  .candidates {
    flex: 1 1 auto;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
    border-block-start: 1px solid var(--color-border);
  }

  .candidate {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    min-block-size: var(--size-tap);
    padding: var(--space-2) var(--space-3);
    border-block-end: 1px solid var(--color-border);
    cursor: pointer;
  }

  .candidate[aria-selected="true"] {
    background: var(--color-raised);
    box-shadow: inset 3px 0 0 var(--color-accent);
  }

  .value {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .detail {
    flex: 0 1 auto;
    color: var(--color-muted);
    font-size: 0.8125rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .actions {
    display: flex;
    flex: 0 0 auto;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-block-start: 1px solid var(--color-border);
  }

  .action {
    min-inline-size: calc(var(--size-tap) * 2);
    min-block-size: var(--size-tap);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }

  .ok {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
</style>

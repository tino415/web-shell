<script lang="ts">
  import type { Buffer, Editor } from "../kernel/contract";
  import { keepFocus } from "../screen/keep-focus";
  import type { CardContent } from "./card-content.svelte";
  import { runCardAction, runFact } from "./open-card";

  interface Props {
    editor: Editor;
    buffer: Buffer;
  }

  let { editor, buffer }: Props = $props();

  const card = $derived(buffer.content as CardContent);

  let about: HTMLElement;

  export function focus(): void {
    about.focus({ preventScroll: true });
  }
</script>

<section class="card" data-testid="card-view" aria-label={card.title} data-buttons-take-enter>
  <div class="about" bind:this={about} tabindex="-1">
    <header>
      <h2>{card.title}</h2>
      {#if card.kind}
        <span class="chip">{card.kind}</span>
      {/if}
    </header>
    <dl>
      {#each card.facts as fact, index (index)}
        <dt>{fact.name}</dt>
        <dd class={{ code: fact.isCode }}>
          {#if fact.run}
            <button
              type="button"
              class="leads-on"
              onpointerdown={keepFocus}
              onclick={() => void runFact(editor, fact)}
            >
              {fact.value}<span aria-hidden="true">›</span>
            </button>
          {:else if fact.tone}
            <span class={["chip", fact.tone]}>{fact.value}</span>
          {:else}
            {fact.value}
          {/if}
        </dd>
      {/each}
    </dl>
  </div>
  {#if card.actions.length > 0}
    <div class="actions" role="toolbar" aria-label="Actions">
      {#each card.actions as action, index (action)}
        <button
          type="button"
          class={{ main: index === 0, "loses-work": action.losesWork }}
          onpointerdown={keepFocus}
          onclick={() => void runCardAction(editor, card, action)}
        >
          {action.label}
        </button>
      {/each}
    </div>
  {/if}
</section>

<style>
  .card {
    display: flex;
    flex-direction: column;
    block-size: 100%;
    min-block-size: 0;
  }

  .about {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-block-size: 0;
    overflow-y: auto;
    outline: none;
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    padding: var(--space-3) var(--space-3) var(--space-1);
  }

  h2 {
    margin: 0;
    font-size: 1.1rem;
    overflow-wrap: anywhere;
  }

  .chip {
    flex: none;
    padding: 2px var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-surface);
    color: var(--color-muted);
    font-size: 0.75rem;
    white-space: nowrap;
  }

  .chip.ok {
    border-color: color-mix(in srgb, var(--color-ok) 40%, transparent);
    background: color-mix(in srgb, var(--color-ok) 10%, var(--color-surface));
    color: var(--color-ok);
  }

  .chip.warn {
    border-color: color-mix(in srgb, var(--color-warn) 40%, transparent);
    background: color-mix(in srgb, var(--color-warn) 10%, var(--color-surface));
    color: var(--color-warn);
  }

  dl {
    display: grid;
    grid-template-columns: fit-content(40%) minmax(0, 1fr);
    margin: 0;
    padding-inline: var(--space-3);
    font-size: 0.875rem;
  }

  dt,
  dd {
    margin: 0;
    padding-block: var(--space-2);
    border-block-end: 1px solid var(--color-border);
    overflow-wrap: anywhere;
  }

  dt {
    padding-inline-end: var(--space-4);
    color: var(--color-muted);
  }

  dd {
    white-space: pre-wrap;
  }

  .code {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }

  button {
    min-block-size: var(--size-tap);
    min-inline-size: var(--size-tap);
    font: inherit;
    cursor: pointer;
  }

  .leads-on {
    display: flex;
    gap: var(--space-1);
    align-items: start;
    inline-size: 100%;
    margin-block: calc(-1 * var(--space-2));
    padding: var(--space-2) 0;
    border: 0;
    background: none;
    color: var(--color-accent);
    text-align: start;
  }

  .actions {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    gap: var(--space-1);
    max-block-size: 50%;
    padding: var(--space-1) var(--space-2);
    overflow-y: auto;
    border-block-start: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .actions button {
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: inherit;
    font-size: 0.875rem;
  }

  .actions .main {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
  }

  .actions .loses-work:not(.main) {
    color: var(--color-fail);
  }

  @media (width < 720px) {
    header {
      margin-block-start: auto;
    }
  }

  @media (width >= 720px) {
    .card {
      inline-size: min(520px, 100%);
      margin-inline: auto;
    }

    .about {
      flex: 0 1 auto;
    }

    .actions {
      padding: var(--space-3);
      border: 0;
      background: none;
    }
  }
</style>

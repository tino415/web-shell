<script lang="ts">
  import { tick } from "svelte";
  import type { Candidate, CandidateKind } from "../../../shared/completion";
  import type { CandidateGroup } from "./candidate-groups";

  let {
    groups,
    current,
    onChoose,
    onToggle,
    onMore,
  }: {
    groups: CandidateGroup[];
    current?: string;
    onChoose(candidate: Candidate): void;
    onToggle(kind: CandidateKind): void;
    onMore(kind: CandidateKind): void;
  } = $props();

  const id = $props.id();
  const descriptionId = (group: CandidateGroup, index: number) => `${id}-${group.kind}-${index}`;

  async function showAll(group: CandidateGroup, event: { currentTarget: HTMLElement }) {
    const section = event.currentTarget.closest("section");
    const firstRevealed = group.shown.length;
    onMore(group.kind);
    await tick();
    section?.querySelectorAll<HTMLElement>(".row")[firstRevealed]?.focus();
  }
</script>

{#each groups as group (group.kind)}
  <section class="group" data-kind={group.kind} aria-labelledby="{id}-{group.kind}">
    <h3 class="title" id="{id}-{group.kind}">
      {#if group.collapsible}
        <button
          type="button"
          class="toggle"
          aria-expanded={!group.collapsed}
          onclick={() => onToggle(group.kind)}
        >
          {group.title}
          <span class="count">{group.count}</span>
          <span class="chevron" aria-hidden="true">{group.collapsed ? "▸" : "▾"}</span>
        </button>
      {:else}
        {group.title} <span class="count">{group.count}</span>
      {/if}
    </h3>
    {#if !group.collapsed}
      <ul class="rows">
        {#each group.shown as candidate, index (candidate.insertText)}
          <li>
            <button
              type="button"
              class="row"
              aria-label={candidate.label}
              aria-describedby={candidate.description ? descriptionId(group, index) : undefined}
              aria-current={candidate.insertText === current ? "true" : undefined}
              onclick={() => onChoose(candidate)}
            >
              <span class="label">{candidate.label}</span>
              {#if candidate.description}
                <span class="description" id={descriptionId(group, index)}>
                  {candidate.description}
                </span>
              {/if}
            </button>
          </li>
        {/each}
      </ul>
      {#if group.hiddenCount > 0}
        <button type="button" class="more" onclick={(event) => showAll(group, event)}>
          {group.hiddenCount} more {group.title.toLowerCase()}
        </button>
      {/if}
    {/if}
  </section>
{/each}

<style>
  .group {
    --kind-color: var(--color-text);
    padding-inline: var(--space-3);
  }

  .group[data-kind="subcommand"] {
    --kind-color: var(--color-kind-subcommand);
  }
  .group[data-kind="command"] {
    --kind-color: var(--color-kind-command);
  }
  .group[data-kind="flag"] {
    --kind-color: var(--color-kind-flag);
  }
  .group[data-kind="directory"] {
    --kind-color: var(--color-kind-directory);
  }
  .group[data-kind="file"] {
    --kind-color: var(--color-kind-file);
  }
  .group[data-kind="variable"] {
    --kind-color: var(--color-kind-variable);
  }
  .group[data-kind="host"] {
    --kind-color: var(--color-kind-host);
  }
  .group[data-kind="value"] {
    --kind-color: var(--color-kind-value);
  }

  .title {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding-block: var(--space-2) var(--space-1);
    background: var(--color-bg);
    color: var(--color-muted);
    font-size: 0.75em;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: var(--size-tap);
    margin-block: calc(var(--space-2) * -1);
    padding: 0;
    border: 0;
    background: none;
    letter-spacing: inherit;
    text-transform: inherit;
    font-weight: inherit;
  }

  .count {
    padding: 0 var(--space-2);
    border-radius: 999px;
    background: var(--color-raised);
    color: var(--color-muted);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0;
  }

  .rows {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
    gap: 0 var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    flex-direction: column;
    justify-content: center;
    box-sizing: border-box;
    inline-size: 100%;
    min-block-size: var(--size-tap);
    padding: var(--space-1) var(--space-2);
    border: 0;
    border-block-end: 1px solid color-mix(in srgb, var(--color-border) 50%, transparent);
    border-radius: 0;
    background: none;
    text-align: start;
  }

  .row:active {
    background: var(--color-raised);
  }

  @media (hover: hover) {
    .row:hover {
      background: var(--color-raised);
    }
  }

  .row[aria-current="true"] {
    box-shadow: inset 3px 0 0 var(--kind-color);
  }

  .label {
    max-inline-size: 100%;
    color: var(--kind-color);
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
  }

  .description {
    display: -webkit-box;
    max-inline-size: 100%;
    overflow: hidden;
    color: var(--color-muted);
    font-size: 0.8125em;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .more {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-2);
    border: 0;
    background: none;
    color: var(--color-accent);
  }
</style>

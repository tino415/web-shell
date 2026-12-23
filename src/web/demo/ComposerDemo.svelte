<script lang="ts">
  import Composer from "../lib/composer/Composer.svelte";
  import { fakeMachine } from "./fake-machine";

  const machine = fakeMachine({
    delayFor: (words) => (words[0] === "ssh" ? 1800 : 40 + Math.random() * 140),
    failsFor: (words) => words[0] === "docker" && words[1] === "logs",
  });

  let line = $state("");
  let ran: string[] = $state([]);
  let saved: string[] = $state([]);
</script>

<main class="page">
  <ol class="blocks" aria-label="Lines run">
    {#each ran as past, index (index)}
      <li><span class="prompt">$</span> {past}</li>
    {:else}
      <li class="hint">Lines you run show up here.</li>
    {/each}
  </ol>
  <div class="dock">
    <Composer
      bind:line
      cwd={machine.cwd}
      home={machine.home}
      disabled={false}
      savedLines={saved}
      complete={machine.complete}
      searchHistory={machine.searchHistory}
      onRun={(run) => (ran = [...ran, run])}
      onSave={(line) => (saved = [line, ...saved])}
      onForget={(line) => (saved = saved.filter((each) => each !== line))}
    />
  </div>
</main>

<style>
  :global(body) {
    margin: 0;
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-ui);
  }

  .page {
    display: flex;
    flex-direction: column;
    block-size: 100dvh;
  }

  .blocks {
    flex: 1 1 auto;
    margin: 0;
    padding: var(--space-3);
    overflow-y: auto;
    font-family: var(--font-mono);
    font-size: 0.875em;
    list-style: none;
  }

  .prompt,
  .hint {
    color: var(--color-muted);
  }

  .dock {
    flex: none;
    border-block-start: 1px solid var(--color-border);
    background: var(--color-surface);
  }
</style>

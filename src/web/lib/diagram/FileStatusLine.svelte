<script lang="ts">
  import { keepFocus } from "../screen/keep-focus";
  import { act } from "./act";
  import type { DiagramController } from "./diagram-controller.svelte";
  import type { FileStatus } from "./file-status";

  let { controller, status }: { controller: DiagramController; status: FileStatus } = $props();

  let isRunning = $state(false);

  const nothingIsMissing = $derived(status.button === undefined && status.tone !== "bad");

  async function run(): Promise<void> {
    const { button } = status;
    if (!button || isRunning) return;
    isRunning = true;
    await act(controller.editor, () => button.run());
    isRunning = false;
  }
</script>

<div class="status" data-testid="file-status" data-tone={status.tone}>
  <span
    class={["dot", status.tone, { hollow: nothingIsMissing && status.tone === "plain" }]}
    aria-hidden="true"
  ></span>
  {#if status.reveal}
    <button
      type="button"
      class="words"
      onpointerdown={keepFocus}
      onclick={() => act(controller.editor, () => status.reveal?.())}
    >
      {status.words}
    </button>
  {:else}
    <span class={["words", { quiet: nothingIsMissing }]}>{status.words}</span>
  {/if}
  {#if status.button}
    <button
      type="button"
      class="missing"
      data-testid="file-status-button"
      disabled={isRunning}
      onpointerdown={keepFocus}
      onclick={run}
    >
      {status.button.label}
    </button>
  {/if}
</div>

<style>
  .status {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 1.75rem;
    padding: var(--space-1) calc(var(--space-1) + env(safe-area-inset-right)) var(--space-1)
      calc(var(--space-3) + env(safe-area-inset-left));
    background: var(--color-bg);
    border-block-start: 1px solid var(--color-border);
    font-size: 0.875rem;
  }

  .dot {
    flex: none;
    inline-size: 0.625rem;
    block-size: 0.625rem;
    border-radius: 50%;
    background: var(--color-warn);
  }

  .good {
    background: var(--color-ok);
  }

  .bad {
    background: var(--color-fail);
  }

  .hollow {
    background: transparent;
    border: 2px solid var(--color-muted);
  }

  .words {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .quiet {
    color: var(--color-muted);
  }

  button {
    min-block-size: var(--size-tap);
    font: inherit;
    touch-action: manipulation;
    user-select: none;
  }

  button.words {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--color-text);
    text-align: start;
  }

  .missing {
    flex: none;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius);
    background: var(--color-accent);
    color: var(--color-on-accent);
    white-space: nowrap;
  }

  .missing:disabled {
    border-color: var(--color-border);
    background: var(--color-raised);
    color: var(--color-muted);
  }
</style>

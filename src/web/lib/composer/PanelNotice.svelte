<script lang="ts">
  import type { RequestStatus } from "./latest-request.svelte";
  import { noticeFor } from "./panel-notice";

  let {
    status,
    offered,
    onRetry,
  }: {
    status: RequestStatus;
    offered: { candidates: readonly unknown[] } | null;
    onRetry(): void;
  } = $props();

  const notice = $derived(noticeFor(status, offered));
</script>

<div class="notice" role="status">
  {#if notice === "slow"}
    <p>Still asking the machine…</p>
  {:else if notice === "failed"}
    <p>No suggestions right now.</p>
    <button type="button" class="retry" onclick={onRetry}>Try again</button>
  {:else if notice === "nothing"}
    <p>Nothing to suggest here. Type a word or add text.</p>
  {/if}
</div>

<style>
  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    color: var(--color-muted);
    font-size: 0.875em;
  }

  .notice:empty {
    display: none;
  }

  p {
    margin: 0;
  }

  .retry {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
  }
</style>

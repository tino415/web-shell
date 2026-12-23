<script lang="ts">
  interface Props {
    text: string;
    action: string;
    onAction(): void;
  }

  let { text, action, onAction }: Props = $props();
</script>

<div class="row" role="status">
  <span class="text">{text}</span>
  <button type="button" onclick={onAction}>{action}</button>
</div>

<style>
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-block-start: 1px solid var(--color-border);
    background: var(--color-raised);
    color: var(--color-text);
    font-size: 0.875rem;
  }

  .text {
    flex: 1 1 12rem;
  }

  button {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }
</style>

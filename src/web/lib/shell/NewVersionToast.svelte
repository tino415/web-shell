<script lang="ts">
  import { keepFocus } from "../screen/keep-focus";

  interface Props {
    onReload(): void;
    onPutAway(): void;
  }

  let { onReload, onPutAway }: Props = $props();
</script>

<div class="toast" role="status">
  <span class="words">A new version is ready.</span>
  <button type="button" onpointerdown={keepFocus} onclick={onReload}>Reload</button>
  <button
    type="button"
    class="cross"
    aria-label="Put away"
    onpointerdown={keepFocus}
    onclick={onPutAway}
  >
    ✕
  </button>
</div>

<style>
  .toast {
    position: absolute;
    inset-block-end: calc(
      var(--space-1) + var(--inset-of-the-last-row, env(safe-area-inset-bottom))
    );
    inset-inline-start: 50%;
    z-index: 30;
    display: flex;
    align-items: center;
    inline-size: max-content;
    max-inline-size: calc(100% - 2 * var(--space-2));
    padding-inline: 18px var(--space-1);
    border-radius: 12px;
    background: light-dark(#23262c, #e8e6e1);
    color: light-dark(#f7f5f0, #17181c);
    box-shadow: 0 8px 28px rgb(0 0 0 / 0.35);
    font-size: 0.875rem;
    transform: translateX(-50%);
    animation: toast 0.2s ease-out;
  }

  .words {
    margin-inline-end: var(--space-2);
  }

  button {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 0;
    border-radius: 7px;
    background: none;
    color: light-dark(#a9bbff, #3d5fd9);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  button:focus-visible {
    outline-color: currentcolor;
    outline-offset: -2px;
  }

  .cross {
    min-inline-size: var(--size-tap);
    color: inherit;
  }

  @keyframes toast {
    from {
      opacity: 0;
      transform: translate(-50%, 8px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .toast {
      animation: none;
    }
  }
</style>

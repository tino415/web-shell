<script lang="ts">
  import { shortPath } from "../paths/short-path";
  import { connectionLabel } from "./connection-label";
  import { machineStatus } from "./machine-status";
  import type { ShellState } from "./shell-state.svelte";

  interface Props {
    shell: ShellState;
    menuOpen: boolean;
    onMenu(): void;
  }

  let { shell, menuOpen, onMenu }: Props = $props();

  const machine = $derived(shell.target?.label ?? "web-shell");
  const cwd = $derived(shell.session?.cwd);
  const home = $derived(shell.target?.facts?.home);
  const connection = $derived(connectionLabel(shell.status));
  const machineState = $derived(shell.target ? machineStatus(shell.target) : undefined);
</script>

<header class="header">
  <button
    type="button"
    class="menu"
    aria-label="Menu"
    aria-haspopup="dialog"
    aria-expanded={menuOpen}
    onclick={onMenu}
  >
    <span aria-hidden="true">☰</span>
  </button>
  <div class="where">
    <h1 class="machine">
      {machine}
      {#if machineState && machineState.state !== "connected"}
        <span class="machine-state" data-state={machineState.state}>· {machineState.words}</span>
      {/if}
    </h1>
    {#if cwd}
      <p class="cwd" title={cwd} aria-label="Directory {cwd}">
        <span class="narrow">{shortPath(cwd, home, 28)}</span>
        <span class="wide">{shortPath(cwd, home, 64)}</span>
      </p>
    {/if}
  </div>
  <div class="connection" data-state={shell.status.kind} role="status">
    <span class="dot" aria-hidden="true"></span>
    <span class="label">{connection}</span>
  </div>
</header>

<style>
  .header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: calc(var(--space-1) + env(safe-area-inset-top))
      calc(var(--space-2) + env(safe-area-inset-right)) var(--space-1)
      calc(var(--space-1) + env(safe-area-inset-left));
    background: var(--color-surface);
    border-block-end: 1px solid var(--color-border);
    min-inline-size: 0;
  }

  .menu {
    flex: 0 0 auto;
    inline-size: var(--size-tap);
    block-size: var(--size-tap);
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    font-size: 1.25rem;
    cursor: pointer;
  }

  .menu:hover {
    background: var(--color-raised);
  }

  .where {
    flex: 1 1 auto;
    min-inline-size: 0;
  }

  .machine {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .machine-state {
    color: var(--color-warn);
    font-weight: 400;
    font-size: 0.8125rem;
  }

  .machine-state[data-state="failed"] {
    color: var(--color-fail);
  }

  .cwd {
    margin: 0;
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .wide {
    display: none;
  }

  @media (min-width: 720px) {
    .narrow {
      display: none;
    }

    .wide {
      display: inline;
    }
  }

  .connection {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: var(--space-1);
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .dot {
    inline-size: 0.5rem;
    block-size: 0.5rem;
    border-radius: 50%;
    background: var(--color-warn);
  }

  [data-state="open"] .dot {
    background: var(--color-ok);
  }

  [data-state="waiting"] .dot,
  [data-state="loggedOut"] .dot,
  [data-state="stopped"] .dot {
    background: var(--color-fail);
  }

  [data-state="open"] .label {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>

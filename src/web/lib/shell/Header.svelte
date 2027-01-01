<script lang="ts">
  import { shortPath } from "../../../shared/short-path";
  import EntryIcon from "../files/EntryIcon.svelte";
  import { keepFocus } from "../screen/keep-focus";
  import { connectionLabel } from "./connection-label";
  import { machineStatus } from "./machine-status";
  import type { ShellState } from "./shell-state.svelte";

  interface OtherBuffer {
    name: string;
    mode: string;
    modified: boolean;
  }

  interface Props {
    shell: ShellState;
    otherBuffer?: OtherBuffer;
    atStart: boolean;
    busy: boolean;
    newVersionInMenu: boolean;
    menuOpen: boolean;
    filesOpen: boolean;
    onMenu(): void;
    onFiles(): void;
    onBuffers(): void;
  }

  let {
    shell,
    otherBuffer,
    atStart,
    busy,
    newVersionInMenu,
    menuOpen,
    filesOpen,
    onMenu,
    onFiles,
    onBuffers,
  }: Props = $props();

  const target = $derived(atStart ? undefined : shell.target);
  const machine = $derived(target?.label ?? "web-shell");
  const cwd = $derived(atStart ? undefined : shell.session?.cwd);
  const home = $derived(target?.facts?.home);
  const connection = $derived(connectionLabel(shell.status));
  const machineState = $derived(target ? machineStatus(target) : undefined);
</script>

<header class="header" data-keeps-its-touches>
  <div class="where" title={otherBuffer ? undefined : cwd}>
    <h1 class="name">
      <button type="button" class="buffers" onpointerdown={keepFocus} onclick={onBuffers}>
        {otherBuffer?.name ?? machine}
      </button>
      {#if !otherBuffer && machineState && machineState.state !== "connected"}
        <span class="machine-state" data-state={machineState.state}>· {machineState.words}</span>
      {/if}
    </h1>
    {#if otherBuffer}
      {#if otherBuffer.modified}
        <span class="modified" role="img" aria-label="modified">•</span>
      {/if}
      <p class="mode">{otherBuffer.mode}</p>
    {:else if cwd}
      <p class="cwd" aria-label="Directory {cwd}">
        <span dir="ltr">{shortPath(cwd, home, Infinity)}</span>
      </p>
    {/if}
  </div>
  {#if busy}
    <span class="busy" role="img" aria-label="Busy"></span>
  {/if}
  <button
    type="button"
    class="files"
    aria-label="Files"
    aria-haspopup="dialog"
    aria-expanded={filesOpen}
    disabled={!shell.isConnected}
    onclick={onFiles}
  >
    <EntryIcon kind="directory" />
  </button>
  <div class="connection" data-state={shell.status.kind} role="status">
    <span class="dot" aria-hidden="true"></span>
    <span class="label">{connection}</span>
  </div>
  <button
    type="button"
    class="menu"
    aria-label="Menu"
    aria-haspopup="dialog"
    aria-expanded={menuOpen}
    aria-describedby={newVersionInMenu ? "new-version-in-menu" : undefined}
    onclick={onMenu}
  >
    Menu
    {#if newVersionInMenu}
      <span id="new-version-in-menu" class="new-version">A new version is ready.</span>
    {/if}
  </button>
</header>

<style>
  .header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: env(safe-area-inset-top) calc(var(--space-2) + env(safe-area-inset-right)) 0
      calc(var(--space-2) + env(safe-area-inset-left));
    background: var(--color-surface);
    border-block-end: 1px solid var(--color-border);
    min-inline-size: 0;
  }

  .where {
    position: relative;
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: var(--space-2);
    min-inline-size: 0;
    min-block-size: var(--size-tap);
    padding-inline: var(--space-2);
  }

  .name {
    display: flex;
    flex: 0 1 auto;
    gap: 0.5ch;
    min-inline-size: 0;
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .buffers {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .buffers::after {
    position: absolute;
    inset: 0;
    content: "";
  }

  .machine-state {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--color-warn);
    font-weight: 400;
    font-size: 0.8125rem;
    line-height: 1.5rem;
  }

  .machine-state[data-state="failed"] {
    color: var(--color-fail);
  }

  .modified {
    flex: 0 0 auto;
    color: var(--color-warn);
  }

  .mode,
  .cwd {
    margin: 0;
    color: var(--color-muted);
    font-size: 0.8125rem;
    white-space: nowrap;
  }

  .mode {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cwd {
    flex: 1 1 0;
    min-inline-size: 4rem;
    overflow: hidden;
    direction: rtl;
    font-family: var(--font-mono);
    text-align: left;
    text-overflow: ellipsis;
  }

  .name:has(.machine-state) ~ .cwd {
    min-inline-size: 0;
  }

  .busy {
    flex: 0 0 auto;
    inline-size: 0.75rem;
    block-size: 0.75rem;
    border: 2px solid var(--color-muted);
    border-block-start-color: var(--color-accent);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  @media (prefers-reduced-motion: reduce) {
    .busy {
      animation: none;
    }
  }

  @keyframes spin {
    to {
      transform: rotate(1turn);
    }
  }

  .files,
  .menu {
    flex: 0 0 auto;
    min-block-size: var(--size-tap);
    border-radius: var(--radius);
    font: inherit;
    cursor: pointer;
  }

  .files {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: var(--size-tap);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-muted);
  }

  .files:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .files:enabled:hover,
  .files[aria-expanded="true"] {
    background: var(--color-raised);
  }

  .files[aria-expanded="true"] {
    color: var(--color-text);
  }

  .menu {
    position: relative;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    background: var(--color-raised);
    color: var(--color-text);
  }

  .new-version {
    position: absolute;
    inset-block-start: var(--space-1);
    inset-inline-end: var(--space-1);
    inline-size: 0.5rem;
    block-size: 0.5rem;
    border-radius: 50%;
    background: var(--color-accent);
    color: transparent;
    font-size: 0;
    overflow: hidden;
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
    inline-size: 0.625rem;
    block-size: 0.625rem;
    border: 2px solid var(--color-warn);
    border-radius: 50%;
  }

  [data-state="open"] .dot {
    border-color: var(--color-ok);
    background: var(--color-ok);
  }

  [data-state="waiting"] .dot,
  [data-state="loggedOut"] .dot,
  [data-state="stopped"] .dot {
    border-color: var(--color-fail);
  }

  .label {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  @media (min-width: 720px) {
    [data-state]:not([data-state="open"]) > .label {
      position: static;
      inline-size: auto;
      block-size: auto;
      clip-path: none;
    }
  }

  @media (width < 720px) {
    .header {
      padding-block: 0 calc(var(--space-1) + env(safe-area-inset-bottom));
      border-block-end: 0;
      border-block-start: 1px solid var(--color-border);
    }
  }
</style>

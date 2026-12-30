<script lang="ts">
  import EntryIcon from "../files/EntryIcon.svelte";
  import { shortPath } from "../paths/short-path";
  import { keepFocus } from "../screen/keep-focus";
  import { connectionLabel } from "./connection-label";
  import { machineStatus } from "./machine-status";
  import type { ShellState } from "./shell-state.svelte";

  interface OtherBuffer {
    name: string;
    mode: string;
  }

  interface Props {
    shell: ShellState;
    otherBuffer?: OtherBuffer;
    atStart: boolean;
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

<header class="header">
  <button
    type="button"
    class="menu"
    aria-label="Menu"
    aria-haspopup="dialog"
    aria-expanded={menuOpen}
    aria-describedby={newVersionInMenu ? "new-version-in-menu" : undefined}
    onclick={onMenu}
  >
    <span aria-hidden="true">☰</span>
    {#if newVersionInMenu}
      <span id="new-version-in-menu" class="new-version">A new version is ready.</span>
    {/if}
  </button>
  <div class="where" title={otherBuffer ? undefined : cwd}>
    <h1 class="machine">
      <button type="button" class="buffers" onpointerdown={keepFocus} onclick={onBuffers}>
        {#if otherBuffer}
          {otherBuffer.name}
        {:else}
          {machine}
          {#if machineState && machineState.state !== "connected"}
            <span class="machine-state" data-state={machineState.state}>
              · {machineState.words}
            </span>
          {/if}
        {/if}
      </button>
    </h1>
    {#if otherBuffer}
      <p class="mode">{otherBuffer.mode}</p>
    {:else if cwd}
      <p class="cwd" aria-label="Directory {cwd}">
        <span class="narrow">{shortPath(cwd, home, 28)}</span>
        <span class="wide">{shortPath(cwd, home, 64)}</span>
      </p>
    {/if}
  </div>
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

  .menu,
  .files {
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

  .menu {
    position: relative;
  }

  .new-version {
    position: absolute;
    inset-block-start: var(--space-2);
    inset-inline-end: var(--space-2);
    inline-size: 0.5rem;
    block-size: 0.5rem;
    border-radius: 50%;
    background: var(--color-accent);
    color: transparent;
    font-size: 0;
    overflow: hidden;
  }

  .files {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--color-muted);
  }

  .files:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .menu:hover,
  .files:enabled:hover,
  .files[aria-expanded="true"] {
    background: var(--color-raised);
  }

  .files[aria-expanded="true"] {
    color: var(--color-text);
  }

  .where {
    position: relative;
    flex: 1 1 auto;
    min-inline-size: 0;
  }

  .buffers {
    max-inline-size: 100%;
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
    inset: calc(-1 * var(--space-1)) 0;
    content: "";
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

  .cwd,
  .mode {
    margin: 0;
    color: var(--color-muted);
    font-size: 0.8125rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cwd {
    font-family: var(--font-mono);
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

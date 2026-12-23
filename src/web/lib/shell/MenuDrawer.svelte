<script lang="ts">
  import { homeShortened, shortenMiddle } from "../blocks/block-format";
  import type { ShellState } from "./shell-state.svelte";

  interface Props {
    shell: ShellState;
    open: boolean;
    buildId: string;
    onClose(): void;
    onLogOut(): void;
  }

  let { shell, open, buildId, onClose, onLogOut }: Props = $props();

  let dialog: HTMLDialogElement;

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });

  const sessions = $derived(
    [...shell.sessions]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((session) => ({
        id: session.id,
        label: shell.targetOf(session)?.label ?? session.targetId,
        directory: directoryOf(session.cwd, session.targetId),
        current: session.id === shell.sessionId,
      })),
  );

  function directoryOf(cwd: string, targetId: string): string {
    const home = shell.targets.find((target) => target.id === targetId)?.facts?.home;
    return shortenMiddle(homeShortened(cwd, home), 40);
  }

  async function openSession(sessionId: string) {
    onClose();
    await shell.openSession(sessionId);
  }

  async function newSession(targetId: string) {
    onClose();
    await shell.newSession(targetId);
  }

  function closeOnBackdrop(event: MouseEvent) {
    if (event.target === dialog) onClose();
  }
</script>

<dialog
  bind:this={dialog}
  class="drawer"
  aria-label="Menu"
  onclose={onClose}
  onclick={closeOnBackdrop}
>
  <div class="panel">
    <div class="top">
      <h2>Sessions</h2>
      <button type="button" class="close" aria-label="Close the menu" onclick={onClose}>✕</button>
    </div>
    {#if sessions.length === 0}
      <p class="muted">No session is open.</p>
    {/if}
    <ul class="sessions">
      {#each sessions as { id, label, directory, current } (id)}
        <li class={{ current }}>
          <button
            type="button"
            class="open"
            aria-current={current ? "true" : undefined}
            aria-label="Open session on {label} in {directory}"
            onclick={() => openSession(id)}
          >
            <span class="label">{label}</span>
            <span class="cwd">{directory}</span>
          </button>
          <button
            type="button"
            class="end"
            aria-label="Close session on {label} in {directory}"
            onclick={() => void shell.closeSession(id)}
          >
            Close
          </button>
        </li>
      {/each}
    </ul>

    <h2>New session</h2>
    <ul class="targets">
      {#each shell.targets as target (target.id)}
        <li>
          <button type="button" class="new" onclick={() => newSession(target.id)}>
            New session on {target.label}
          </button>
          {#if target.status === "failed"}
            <p class="muted">{target.failure ?? "The machine could not be reached."}</p>
          {/if}
        </li>
      {/each}
    </ul>

    <div class="account">
      <button type="button" class="logout" onclick={onLogOut}>Log out</button>
      <p class="muted build">Build {buildId}</p>
    </div>
  </div>
</dialog>

<style>
  .drawer {
    margin: 0;
    padding: 0;
    inline-size: min(22rem, 88vw);
    max-inline-size: none;
    block-size: 100dvh;
    max-block-size: none;
    border: 0;
    border-inline-end: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
  }

  .drawer::backdrop {
    background: rgb(0 0 0 / 0.45);
  }

  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-block-size: 100%;
    box-sizing: border-box;
    padding: calc(var(--space-3) + env(safe-area-inset-top)) var(--space-3)
      calc(var(--space-3) + env(safe-area-inset-bottom))
      calc(var(--space-3) + env(safe-area-inset-left));
  }

  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  h2 {
    margin: var(--space-2) 0 0;
    color: var(--color-muted);
    font-size: 0.8125rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .sessions li {
    display: flex;
    gap: var(--space-1);
    border-radius: var(--radius);
  }

  .sessions li.current {
    background: var(--color-raised);
    box-shadow: inset 3px 0 0 var(--color-accent);
  }

  button {
    min-block-size: var(--size-tap);
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:hover {
    background: var(--color-raised);
  }

  .open {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    justify-content: center;
    min-inline-size: 0;
    padding: var(--space-1) var(--space-3);
    text-align: start;
  }

  .label {
    font-weight: 600;
  }

  .cwd {
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }

  .end,
  .close {
    flex: 0 0 auto;
    padding: 0 var(--space-3);
    color: var(--color-muted);
  }

  .new,
  .logout {
    inline-size: 100%;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    text-align: start;
  }

  .new {
    color: var(--color-accent);
  }

  .account {
    margin-block-start: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-block-start: var(--space-4);
  }

  .muted {
    margin: 0;
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .build {
    font-family: var(--font-mono);
  }
</style>

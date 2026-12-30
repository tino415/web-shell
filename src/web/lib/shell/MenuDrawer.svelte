<script lang="ts">
  import { tick } from "svelte";
  import type { SessionId } from "../../../shared/protocol";
  import type { Buffer } from "../kernel";
  import type { LispValue } from "../lisp/values";
  import type { SlideList } from "../picker/slide-list";
  import type { TextSize } from "../terminal/text-size";
  import { machineStatus } from "./machine-status";
  import { folderOf, oldestFirst } from "./session-names";
  import type { ShellState } from "./shell-state.svelte";
  import SlideListSetting from "./SlideListSetting.svelte";
  import TextSizeSetting from "./TextSizeSetting.svelte";

  const frameCommands = [
    { label: "Run a command", command: "execute-extended-command" },
    { label: "Buffers", command: "list-buffers" },
    { label: "Keys", command: "describe-bindings" },
    { label: "Messages", command: "view-messages" },
  ];

  interface Props {
    shell: ShellState;
    open: boolean;
    buildId: string;
    textSize: TextSize;
    slideList: SlideList;
    offersNewVersion: boolean;
    bufferOf(sessionId: SessionId): Buffer | undefined;
    onCommand(name: string, ...args: LispValue[]): Promise<void>;
    onClose(): void;
  }

  let {
    shell,
    open,
    buildId,
    textSize,
    slideList,
    offersNewVersion,
    bufferOf,
    onCommand,
    onClose,
  }: Props = $props();

  let dialog: HTMLDialogElement;

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });

  const sessions = $derived(
    oldestFirst(shell.sessions).map((session) => ({
      id: session.id,
      label: shell.targetOf(session)?.label ?? session.targetId,
      directory: folderOf(shell, session),
      current: session.id === shell.sessionId,
    })),
  );

  const machines = $derived(
    shell.targets.map((target) => ({
      target,
      status: machineStatus(
        target,
        shell.startingOn.has(target.id),
        shell.startFailures.get(target.id),
      ),
    })),
  );

  async function openSession(sessionId: SessionId) {
    await leave();
    runOnSession("switch-to-buffer", sessionId);
  }

  function runOnSession(command: string, sessionId: SessionId) {
    const buffer = bufferOf(sessionId);
    if (buffer) void onCommand(command, buffer);
  }

  async function newSession(targetId: string) {
    await onCommand("shell", targetId);
    if (!shell.startFailures.has(targetId)) onClose();
  }

  async function leaveWith(command: string) {
    await leave();
    await onCommand(command);
  }

  async function leave() {
    onClose();
    await tick();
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
    {#if offersNewVersion}
      <button type="button" class="new-version" onclick={() => leaveWith("reload-app")}>
        Reload to the new version
      </button>
    {/if}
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
            onclick={() => runOnSession("kill-buffer", id)}
          >
            Close
          </button>
        </li>
      {/each}
    </ul>

    <h2>Machines</h2>
    <ul class="machines">
      {#each machines as { target, status } (target.id)}
        <li class="machine" data-state={status.state} aria-label={target.label}>
          <p class="machine-head">
            <span class="label">{target.label}</span>
            <span class="state" role="status">
              <span class="dot" aria-hidden="true"></span>{status.words}
            </span>
          </p>
          {#if status.failure}
            <p class="failure">{status.failure}</p>
          {/if}
          <button
            type="button"
            class="new"
            disabled={status.state === "connecting"}
            onclick={() => newSession(target.id)}
          >
            {#if status.failure}
              Try again on {target.label}
            {:else}
              New session on {target.label}
            {/if}
          </button>
        </li>
      {/each}
    </ul>

    <h2>Commands</h2>
    <ul class="commands">
      {#each frameCommands as { label, command } (command)}
        <li>
          <button type="button" class="command" onclick={() => leaveWith(command)}>{label}</button>
        </li>
      {/each}
    </ul>

    <h2>Text size</h2>
    <TextSizeSetting
      size={textSize}
      columns={shell.terminalSize.cols}
      onChange={(size) => void onCommand("set-text-size", size)}
    />

    <section class="touch-only">
      <h2>Slide list</h2>
      <SlideListSetting
        list={slideList}
        onChange={(list) => void onCommand("set-slide-list", list)}
      />
    </section>

    <div class="account">
      <button type="button" class="logout" onclick={() => leaveWith("log-out")}>Log out</button>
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
    min-inline-size: var(--size-tap);
    padding: 0 var(--space-3);
    color: var(--color-muted);
  }

  .new,
  .new-version,
  .command,
  .logout {
    inline-size: 100%;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    text-align: start;
  }

  .new,
  .new-version {
    color: var(--color-accent);
  }

  .new:disabled {
    color: var(--color-muted);
    cursor: default;
  }

  .machine {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding-block-end: var(--space-2);
  }

  .machine-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    margin: 0;
    padding-inline: var(--space-3) var(--space-1);
  }

  .state {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .dot {
    inline-size: 0.5rem;
    block-size: 0.5rem;
    border-radius: 50%;
    background: var(--color-muted);
  }

  [data-state="connected"] .dot {
    background: var(--color-ok);
  }

  [data-state="connecting"] .dot {
    background: var(--color-warn);
  }

  [data-state="failed"] .dot {
    background: var(--color-fail);
  }

  .failure {
    margin: 0;
    padding-inline: var(--space-3);
    color: var(--color-fail);
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }

  .touch-only {
    display: contents;
  }

  @media (pointer: fine), (pointer: none) {
    .touch-only {
      display: none;
    }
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

<script lang="ts">
  import { tick } from "svelte";
  import type { Editor } from "../kernel";
  import { keysOfCommand } from "../screen/command-keys";

  const rows = [
    { label: "Run a command", command: "execute-extended-command" },
    { label: "Open a file", command: "find-file" },
    { label: "Open a folder", command: "open-directory" },
    { label: "Manage files", command: "manage-files" },
    { label: "New shell", command: "shell" },
    { label: "Buffers", command: "list-buffers" },
    { label: "Close this buffer", command: "kill-buffer" },
    { label: "Keys", command: "describe-bindings" },
    { label: "Messages", command: "view-messages" },
    { label: "Init file", command: "edit-init-file" },
    { label: "Machines and settings", command: "machines-and-settings" },
    { label: "Log out", command: "log-out" },
  ];
  const newVersion = { label: "Reload to the new version", command: "reload-app" };

  interface Props {
    editor: Editor;
    open: boolean;
    offersNewVersion: boolean;
    onClose(): void;
  }

  let { editor, open, offersNewVersion, onClose }: Props = $props();

  let dialog: HTMLDialogElement;

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });

  const shownRows = $derived(open ? rowsWithTheirKeys() : []);

  function rowsWithTheirKeys() {
    return (offersNewVersion ? [newVersion, ...rows] : rows).map((row) => ({
      ...row,
      keys: keysOfCommand(editor, row.command),
    }));
  }

  async function leaveWith(command: string) {
    onClose();
    await tick();
    await editor.runCommand(command, undefined, "menu");
  }

  function closeOnBackdrop(event: MouseEvent) {
    if (event.target === dialog) onClose();
  }
</script>

<dialog
  bind:this={dialog}
  class="sheet"
  aria-label="Menu"
  onclose={onClose}
  onclick={closeOnBackdrop}
>
  <div class="rows">
    {#each shownRows as { label, command, keys } (command)}
      <button
        type="button"
        class={["row", { "new-version": command === newVersion.command }]}
        data-command={command}
        aria-describedby={keys ? `menu-key-of-${command}` : undefined}
        onclick={() => leaveWith(command)}
      >
        <span>{label}</span>
        {#if keys}
          <span class="keys" id="menu-key-of-{command}" aria-hidden="true">{keys}</span>
        {/if}
      </button>
    {/each}
  </div>
</dialog>

<style>
  .sheet {
    --under-the-bar: calc(env(safe-area-inset-top) + var(--size-tap) + 1px);
    inset-block: calc(var(--viewport-top, 0px) + var(--under-the-bar)) auto;
    inset-inline: auto env(safe-area-inset-right);
    margin: 0;
    padding: 0;
    min-inline-size: min(18rem, 100vw);
    max-inline-size: 100vw;
    max-block-size: calc(
      var(--viewport-height, 100dvh) - var(--under-the-bar) - env(safe-area-inset-bottom)
    );
    overflow: auto;
    overscroll-behavior: contain;
    background: var(--color-surface);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: 0 0 var(--radius) var(--radius);
  }

  .sheet::backdrop {
    background: color-mix(in srgb, var(--color-bg) 50%, transparent);
  }

  .rows {
    display: flex;
    flex-direction: column;
    padding: var(--space-1);
  }

  .row {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: none;
    border-radius: var(--radius);
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .row:hover {
    background: var(--color-raised);
  }

  .row:focus-visible {
    outline-offset: -2px;
  }

  .new-version {
    color: var(--color-accent);
  }

  .keys {
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }

  @media (width < 720px) {
    .sheet {
      --over-the-bar: calc(env(safe-area-inset-bottom) + var(--space-1) + var(--size-tap) + 1px);
      inset-block: auto
        calc(
          100dvh - var(--viewport-top, 0px) - var(--viewport-height, 100dvh) + var(--over-the-bar)
        );
      max-block-size: calc(
        var(--viewport-height, 100dvh) - var(--over-the-bar) - env(safe-area-inset-top)
      );
      border-radius: var(--radius) var(--radius) 0 0;
    }

    .sheet[open] {
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .rows {
      flex-direction: column-reverse;
      min-block-size: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
  }
</style>

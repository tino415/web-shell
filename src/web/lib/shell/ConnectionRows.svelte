<script lang="ts">
  import type { AppUpdate } from "../app/app-update.svelte";
  import type { Connection } from "../connection/connection";
  import { unreachableSentence } from "./connection-label";
  import DockRow from "./DockRow.svelte";
  import type { ShellState } from "./shell-state.svelte";

  interface Props {
    shell: ShellState;
    connection: Connection;
    update: AppUpdate;
  }

  let { shell, connection, update }: Props = $props();

  let now = $state(Date.now());

  $effect(() => {
    if (shell.status.kind !== "waiting") return;
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
</script>

{#if update.ready}
  <DockRow text="A new version is ready." action="Reload" onAction={() => void update.reload()} />
{/if}
{#if shell.serverUnreachable}
  <DockRow
    text={unreachableSentence(shell.status, now)}
    action="Retry"
    onAction={() => connection.reconnectNow()}
  />
{/if}

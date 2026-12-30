<script lang="ts">
  import type { Connection } from "../connection/connection";
  import { unreachableSentence } from "./connection-label";
  import DockRow from "./DockRow.svelte";
  import type { ShellState } from "./shell-state.svelte";

  interface Props {
    shell: ShellState;
    connection: Connection;
  }

  let { shell, connection }: Props = $props();

  let now = $state(Date.now());

  $effect(() => {
    if (shell.status.kind !== "waiting") return;
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
</script>

{#if shell.serverUnreachable}
  <DockRow
    text={unreachableSentence(shell.status, now)}
    action="Retry"
    onAction={() => connection.reconnectNow()}
  />
{/if}

<script lang="ts">
  import type { Buffer, Editor } from "../kernel/contract";

  interface Props {
    editor: Editor;
    buffer: Buffer;
  }

  let { buffer }: Props = $props();

  export function focus(): void {
    (buffer.content as { focusCalls: number }).focusCalls++;
  }
</script>

<p data-testid="probe-view">{buffer.name}</p>

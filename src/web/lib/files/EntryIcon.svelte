<script lang="ts">
  import type { EntryKind } from "../../../shared/files";

  let { kind }: { kind: EntryKind } = $props();
</script>

<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
  {#if kind === "directory"}
    <path
      d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.4l2 2.2h8.6A1.5 1.5 0 0 1 21 9.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"
      fill="currentColor"
      fill-opacity="0.22"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linejoin="round"
    />
  {:else}
    <path
      d="M7 3.5h7l4 4v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z M14 3.5v4h4"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linejoin="round"
    />
  {/if}
</svg>

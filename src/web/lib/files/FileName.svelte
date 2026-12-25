<script lang="ts">
  import { partsOfName } from "./spaces-in-name";

  let { name }: { name: string } = $props();
</script>

{#each partsOfName(name) as { text, easilyMissed }}{#if easilyMissed}<span class="space">
      {text}
    </span>{:else}{text}{/if}{/each}

<style>
  .space {
    border-radius: 2px;
    background: color-mix(in srgb, var(--color-warn) 35%, transparent);
    white-space: break-spaces;
  }
</style>

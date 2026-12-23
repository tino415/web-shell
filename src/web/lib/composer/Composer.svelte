<script lang="ts">
  import type { ComposerProps } from "./contract";

  let { line = $bindable(""), disabled, onRun }: ComposerProps = $props();

  function run(event: SubmitEvent) {
    event.preventDefault();
    if (line.trim() === "") return;
    onRun(line);
    line = "";
  }
</script>

<form class="composer" onsubmit={run}>
  <input
    bind:value={line}
    {disabled}
    autocapitalize="off"
    autocomplete="off"
    spellcheck="false"
    aria-label="Command line"
  />
  <button type="submit" {disabled}>Run</button>
</form>

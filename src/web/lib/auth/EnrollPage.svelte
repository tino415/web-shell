<script lang="ts">
  import { untrack } from "svelte";
  import { enrollPasskey } from "./auth-api";
  import AuthFrame from "./AuthFrame.svelte";

  let { initialCode, onEnrolled }: { initialCode: string; onEnrolled(): void } = $props();

  let code = $state(untrack(() => initialCode));
  let busy = $state(false);
  let problem = $state<string | undefined>(undefined);

  async function enroll(event: SubmitEvent) {
    event.preventDefault();
    if (code.trim() === "") {
      problem = "Enter the code that web-shell enroll printed.";
      return;
    }
    busy = true;
    problem = undefined;
    try {
      await enrollPasskey(code.trim());
      onEnrolled();
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    } finally {
      busy = false;
    }
  }
</script>

<AuthFrame title="Add a passkey">
  <p>
    Run <code>web-shell enroll</code> on the machine for a one-time code, then create a passkey on this
    device with it.
  </p>
  <form class="form" onsubmit={enroll}>
    <label for="enroll-code">Enroll code</label>
    <input
      id="enroll-code"
      bind:value={code}
      autocomplete="one-time-code"
      autocapitalize="characters"
      spellcheck="false"
      aria-invalid={problem !== undefined}
      aria-describedby={problem ? "enroll-problem" : undefined}
    />
    <button type="submit" class="primary" disabled={busy}>
      {busy ? "Waiting for the passkey…" : "Create passkey"}
    </button>
  </form>
  {#if problem}
    <p class="error" id="enroll-problem" role="alert">{problem}</p>
  {/if}
  <p><a href="/">Back to the login</a></p>
</AuthFrame>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  label {
    font-weight: 600;
  }

  input {
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: 1.0625rem;
    letter-spacing: 0.06em;
  }

  input:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }
</style>

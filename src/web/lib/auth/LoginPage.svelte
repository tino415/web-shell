<script lang="ts">
  import { logInWithPasskey } from "./auth-api";
  import AuthFrame from "./AuthFrame.svelte";

  let { hasPasskeys, onLoggedIn }: { hasPasskeys: boolean; onLoggedIn(): void } = $props();

  let busy = $state(false);
  let problem = $state<string | undefined>(undefined);

  async function logIn() {
    busy = true;
    problem = undefined;
    try {
      await logInWithPasskey();
      onLoggedIn();
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    } finally {
      busy = false;
    }
  }
</script>

{#if hasPasskeys}
  <AuthFrame title="Log in">
    <p>Use the passkey you created for this shell.</p>
    <button type="button" class="primary" disabled={busy} onclick={logIn}>
      {busy ? "Waiting for the passkey…" : "Log in with a passkey"}
    </button>
    {#if problem}
      <p class="error" role="alert">{problem}</p>
    {/if}
    <p>New device? <a href="/enroll">Add it with an enroll code</a>.</p>
  </AuthFrame>
{:else}
  <AuthFrame title="Set up a passkey">
    <p>No passkey is set up yet.</p>
    <p>
      On the machine that runs web-shell, run <code>web-shell enroll</code>. It prints a one-time
      code: open the address it shows, or enter the code here.
    </p>
    <a class="primary link" href="/enroll">Enter an enroll code</a>
  </AuthFrame>
{/if}

<style>
  .link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
    color: var(--color-on-accent) !important;
  }
</style>

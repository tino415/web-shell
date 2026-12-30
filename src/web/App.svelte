<script lang="ts">
  import { onMount } from "svelte";
  import type { AppUpdate } from "./lib/app/app-update.svelte";
  import { fetchAuthState } from "./lib/auth/auth-api";
  import EnrollPage from "./lib/auth/EnrollPage.svelte";
  import LoginPage from "./lib/auth/LoginPage.svelte";
  import { forgetFolders } from "./lib/files/recent-folders";
  import { followTappedShells, takeTappedShell } from "./lib/notifications/tapped-shell";
  import Shell from "./lib/shell/Shell.svelte";
  import type { SessionId } from "../shared/protocol";

  let { buildId, update }: { buildId: string; update: AppUpdate } = $props();

  type Screen =
    | { kind: "checking" }
    | { kind: "enroll"; code: string }
    | { kind: "login"; hasPasskeys: boolean }
    | { kind: "shell" };

  let screen = $state<Screen>({ kind: "checking" });
  let tappedShell = $state<SessionId | undefined>(takeTappedShell());

  onMount(() => {
    if (location.pathname === "/enroll") {
      screen = { kind: "enroll", code: new URLSearchParams(location.search).get("code") ?? "" };
      history.replaceState(null, "", "/enroll");
    } else {
      void checkLogin();
    }
    return followTappedShells((sessionId) => (tappedShell = sessionId));
  });

  async function checkLogin() {
    try {
      const state = await fetchAuthState();
      if (!state.loggedIn) forgetFolders();
      screen = state.loggedIn
        ? { kind: "shell" }
        : { kind: "login", hasPasskeys: state.hasPasskeys };
    } catch {
      screen = { kind: "shell" };
    }
  }

  function enterShell() {
    history.replaceState(null, "", "/");
    tappedShell = undefined;
    screen = { kind: "shell" };
  }
</script>

{#if screen.kind === "enroll"}
  <EnrollPage initialCode={screen.code} onEnrolled={enterShell} />
{:else if screen.kind === "login"}
  <LoginPage hasPasskeys={screen.hasPasskeys} onLoggedIn={enterShell} />
{:else if screen.kind === "shell"}
  <Shell {buildId} {update} bind:tappedShell onLoggedOut={() => void checkLogin()} />
{/if}

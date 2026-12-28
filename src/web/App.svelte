<script lang="ts">
  import { onMount } from "svelte";
  import type { AppUpdate } from "./lib/app/app-update.svelte";
  import { fetchAuthState } from "./lib/auth/auth-api";
  import EnrollPage from "./lib/auth/EnrollPage.svelte";
  import LoginPage from "./lib/auth/LoginPage.svelte";
  import { forgetFolders } from "./lib/files/recent-folders";
  import Shell from "./lib/shell/Shell.svelte";

  let { buildId, update }: { buildId: string; update: AppUpdate } = $props();

  type Screen =
    | { kind: "checking" }
    | { kind: "enroll"; code: string }
    | { kind: "login"; hasPasskeys: boolean }
    | { kind: "shell" };

  let screen = $state<Screen>({ kind: "checking" });

  onMount(() => {
    if (location.pathname === "/enroll") {
      screen = { kind: "enroll", code: new URLSearchParams(location.search).get("code") ?? "" };
      history.replaceState(null, "", "/enroll");
    } else {
      void checkLogin();
    }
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
    screen = { kind: "shell" };
  }
</script>

{#if screen.kind === "enroll"}
  <EnrollPage initialCode={screen.code} onEnrolled={enterShell} />
{:else if screen.kind === "login"}
  <LoginPage hasPasskeys={screen.hasPasskeys} onLoggedIn={enterShell} />
{:else if screen.kind === "shell"}
  <Shell {buildId} {update} onLoggedOut={() => void checkLogin()} />
{/if}

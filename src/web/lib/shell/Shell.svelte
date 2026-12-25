<script lang="ts">
  import type { Terminal } from "@xterm/xterm";
  import { onMount } from "svelte";
  import type { BlockId } from "../../../shared/protocol";
  import { appendWord } from "../../../shared/shell";
  import type { AppUpdate } from "../app/app-update.svelte";
  import { fetchAuthState, logOut } from "../auth/auth-api";
  import BlockList from "../blocks/BlockList.svelte";
  import Composer from "../composer/Composer.svelte";
  import { openBrowserSocket, websocketUrl } from "../connection/browser-socket";
  import { Connection } from "../connection/connection";
  import FileExplorer from "../files/FileExplorer.svelte";
  import { BlockFocus } from "../keys/block-focus.svelte";
  import KeyBar from "../keys/KeyBar.svelte";
  import { offscreenRenderer } from "../output/output-renderer";
  import { readTerminalLook, type TerminalLook } from "../terminal/terminal-look";
  import { unreachableSentence } from "./connection-label";
  import DockRow from "./DockRow.svelte";
  import Header from "./Header.svelte";
  import MenuDrawer from "./MenuDrawer.svelte";
  import { pageTitle } from "./page-title";
  import { browserSessionMemory } from "./session-memory";
  import { ShellState } from "./shell-state.svelte";
  import { followVisualViewport } from "./visual-viewport";

  interface Props {
    buildId: string;
    update: AppUpdate;
    onLoggedOut(): void;
  }

  let { buildId, update, onLoggedOut }: Props = $props();

  const connection = new Connection({
    url: websocketUrl(location),
    openSocket: openBrowserSocket,
    isLoggedIn: async () => (await fetchAuthState()).loggedIn,
  });
  const shell = new ShellState({
    connection,
    renderer: offscreenRenderer(),
    memory: browserSessionMemory,
  });
  const focus = new BlockFocus();
  const terminals = new Map<BlockId, Terminal>();

  let root: HTMLDivElement;
  let look = $state.raw<TerminalLook | undefined>(undefined);
  let menuOpen = $state(false);
  let filesOpen = $state(false);
  let composerFolded = $state(false);
  let dockHeight = $state(0);
  let now = $state(Date.now());

  onMount(() => {
    look = readTerminalLook(root);
    const colourScheme = matchMedia("(prefers-color-scheme: dark)");
    const restyle = () => (look = readTerminalLook(root));
    colourScheme.addEventListener("change", restyle);
    const stopFollowing = followVisualViewport(document.documentElement);
    const reconnect = () => connection.reconnectNow();
    const reconnectWhenShown = () => {
      if (document.visibilityState === "visible") reconnect();
    };
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", reconnectWhenShown);
    connection.start();
    return () => {
      colourScheme.removeEventListener("change", restyle);
      stopFollowing();
      window.removeEventListener("online", reconnect);
      document.removeEventListener("visibilitychange", reconnectWhenShown);
      connection.stop();
    };
  });

  $effect(() => {
    if (shell.status.kind === "loggedOut") onLoggedOut();
  });

  $effect(() => {
    if (shell.status.kind !== "waiting") return;
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  $effect(() => {
    document.title = pageTitle(shell.session?.cwd, shell.target?.facts?.home);
  });

  $effect(() => {
    if (shell.notice === undefined) return;
    const timer = setTimeout(() => shell.dismissNotice(), 6000);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    void shell.sessionId;
    composerFolded = false;
  });

  function leaveBlock() {
    const fullScreen = focus.fullScreen;
    focus.release();
    composerFolded = false;
    if (fullScreen) shell.resizeBlock(fullScreen.blockId, shell.terminalSize);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  function putBack(line: string) {
    if (focus.focused !== undefined) leaveBlock();
    composerFolded = false;
    shell.composerLine = line;
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      shell.notice = `Copied ${what}.`;
    } catch {
      shell.notice = `Could not copy ${what}: the browser refused.`;
    }
  }

  function sendToFocused(data: string) {
    if (focus.focused !== undefined) shell.input(focus.focused, data);
  }

  function focusedUsesApplicationCursor(): boolean {
    const terminal = focus.focused === undefined ? undefined : terminals.get(focus.focused);
    return terminal?.modes.applicationCursorKeysMode ?? false;
  }

  async function logOutHere() {
    menuOpen = false;
    if (await shell.logOut(logOut)) onLoggedOut();
  }
</script>

<div class="shell" bind:this={root} style:--dock-height="{dockHeight}px">
  <Header
    {shell}
    {menuOpen}
    {filesOpen}
    onMenu={() => (menuOpen = true)}
    onFiles={() => (filesOpen = true)}
  />
  <main class="main">
    {#if look}
      <BlockList
        {shell}
        {focus}
        {look}
        {terminals}
        onPutBack={putBack}
        onCopy={copy}
        onReading={() => (composerFolded = true)}
      />
    {/if}
  </main>
  <div class="dock" bind:clientHeight={dockHeight}>
    {#if shell.notice}
      <div class="notice" role="status">
        <span>{shell.notice}</span>
        <button type="button" aria-label="Dismiss" onclick={() => shell.dismissNotice()}>✕</button>
      </div>
    {/if}
    {#if update.ready}
      <DockRow
        text="A new version is ready."
        action="Reload"
        onAction={() => void update.reload()}
      />
    {/if}
    {#if shell.serverUnreachable}
      <DockRow
        text={unreachableSentence(shell.status, now)}
        action="Retry"
        onAction={() => connection.reconnectNow()}
      />
    {/if}
    {#if focus.focused !== undefined}
      <KeyBar
        {focus}
        applicationCursor={focusedUsesApplicationCursor}
        onSend={sendToFocused}
        onDone={leaveBlock}
      />
    {/if}
    <div class="composer-slot" hidden={focus.focused !== undefined}>
      <Composer
        bind:line={shell.composerLine}
        bind:folded={composerFolded}
        cwd={shell.session?.cwd ?? ""}
        home={shell.target?.facts?.home}
        disabled={!shell.canRun}
        session={shell.sessionId}
        savedLines={shell.savedLines}
        complete={(request) => shell.complete(request)}
        searchHistory={(query, limit) => shell.searchHistory(query, limit)}
        onRun={(line) => void shell.run(line)}
        onSave={(line) => void shell.saveCommand(line)}
        onForget={(line) => void shell.forgetCommand(line)}
      />
    </div>
  </div>
  <MenuDrawer
    {shell}
    open={menuOpen}
    {buildId}
    onClose={() => (menuOpen = false)}
    onLogOut={logOutHere}
  />
  <FileExplorer
    {shell}
    open={filesOpen}
    onClose={() => (filesOpen = false)}
    onAddWord={(word) => putBack(appendWord(shell.composerLine, word).line)}
  />
</div>

<style>
  .shell {
    position: fixed;
    inset-inline: 0;
    inset-block-start: var(--viewport-top, 0px);
    block-size: var(--viewport-height, 100dvh);
    display: grid;
    grid-template-rows: auto minmax(var(--size-tap), 1fr) minmax(0, auto);
    overflow: hidden;
    background: var(--color-bg);
  }

  .main {
    display: grid;
    min-block-size: 0;
  }

  .dock {
    position: relative;
    z-index: 30;
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
    min-block-size: 0;
  }

  .composer-slot {
    display: flex;
    flex-direction: column;
    flex: 0 1 auto;
    min-block-size: 0;
  }

  .composer-slot[hidden] {
    display: none;
  }

  .notice {
    position: absolute;
    inset-block-end: calc(100% + var(--space-2));
    inset-inline: var(--space-2);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font-size: 0.875rem;
    box-shadow: 0 6px 18px rgb(0 0 0 / 0.3);
  }

  .notice span {
    flex: 1 1 auto;
  }

  .notice button {
    inline-size: var(--size-tap);
    block-size: var(--size-tap);
    border: 0;
    background: transparent;
    color: var(--color-muted);
    cursor: pointer;
  }
</style>

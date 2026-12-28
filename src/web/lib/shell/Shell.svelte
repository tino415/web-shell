<script lang="ts">
  import type { Terminal } from "@xterm/xterm";
  import { onMount, tick, untrack } from "svelte";
  import type { BlockId } from "../../../shared/protocol";
  import type { AppUpdate } from "../app/app-update.svelte";
  import { fetchAuthState, logOut } from "../auth/auth-api";
  import BlockList from "../blocks/BlockList.svelte";
  import Composer from "../composer/Composer.svelte";
  import { openBrowserSocket, websocketUrl } from "../connection/browser-socket";
  import { Connection } from "../connection/connection";
  import FileExplorer from "../files/FileExplorer.svelte";
  import { forgetFolders } from "../files/recent-folders";
  import { BlockFocus } from "../keys/block-focus.svelte";
  import KeyBar from "../keys/KeyBar.svelte";
  import { offscreenRenderer } from "../output/output-renderer";
  import { textIsSelected } from "../output/text-is-selected";
  import { WordPick, type TappedWord } from "../output/word-pick.svelte";
  import { recallSlideList, rememberSlideList, type SlideList } from "../picker/slide-list";
  import { recallPanelBody, rememberPanelBody } from "../swipe/panel-body";
  import { readTerminalLook, type TerminalLook } from "../terminal/terminal-look";
  import { asRem, recallTextSize, rememberTextSize, type TextSize } from "../terminal/text-size";
  import { unreachableSentence } from "./connection-label";
  import DockRow from "./DockRow.svelte";
  import Header from "./Header.svelte";
  import MenuDrawer from "./MenuDrawer.svelte";
  import { pageTitle } from "./page-title";
  import PickedWordRow from "./PickedWordRow.svelte";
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
  const wordPick = new WordPick();

  let root: HTMLDivElement;
  let composer: Composer;
  let look = $state.raw<TerminalLook | undefined>(undefined);
  let textSize = $state<TextSize>(recallTextSize());
  let slideList = $state<SlideList>(recallSlideList());
  const panelBody = recallPanelBody();
  let menuOpen = $state(false);
  let filesOpen = $state(false);
  let composerFolded = $state(false);
  let dockHeight = $state(0);
  let now = $state(Date.now());

  onMount(() => {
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
    void textSize;
    look = readTerminalLook(root);
  });

  $effect(() => {
    if (shell.status.kind === "loggedOut") loginEnded();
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
    untrack(releaseFocus);
    composerFolded = false;
    wordPick.close();
  });

  function pickWord(tapped: TappedWord, onPicked: () => void) {
    wordPick.pick(tapped, () => {
      composerFolded = true;
      onPicked();
    });
  }

  async function addToLine(text: string) {
    if (!composer.addPickedWord(text)) return tellNotAdded("word");
    if (focus.focused !== undefined) releaseBlock();
    await closeRow();
  }

  function addPath(raw: string): boolean {
    const added = composer.addWord(raw);
    if (added) showComposer();
    else tellNotAdded("path");
    return added;
  }

  function tellNotAdded(what: string) {
    shell.notice = `Could not add the ${what}: the line is unfinished or would be too long.`;
  }

  async function copyPicked(text: string) {
    const word = wordPick.current;
    const copied = await copy(text, "the word");
    if (copied && wordPick.isSettledOn(word)) await closeRow();
  }

  async function closeRow() {
    wordPick.close();
    if (textIsSelected()) return;
    await tick();
    const mayOpenKeyboard = !matchMedia("(pointer: coarse)").matches;
    if (focus.focused === undefined) composer.takeFocus({ mayOpenKeyboard });
    else if (mayOpenKeyboard) terminals.get(focus.focused)?.focus();
  }

  function run(line: string) {
    wordPick.close();
    void shell.run(line);
  }

  function leaveBlock() {
    releaseBlock();
    composerFolded = false;
  }

  function releaseBlock() {
    releaseFocus();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  function releaseFocus() {
    const fullScreen = focus.fullScreen;
    focus.release();
    if (fullScreen) shell.resizeBlock(fullScreen.blockId, shell.terminalSize);
  }

  function focusedEnded() {
    if (wordPick.current === undefined) composerFolded = false;
  }

  function putBack(line: string) {
    showComposer();
    composer.replaceLine(line);
  }

  function showComposer() {
    if (focus.focused !== undefined) releaseBlock();
    composerFolded = false;
  }

  async function copy(text: string, what: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      shell.notice = `Copied ${what}.`;
      return true;
    } catch {
      shell.notice = `Could not copy ${what}: the browser refused.`;
      return false;
    }
  }

  function sendToFocused(data: string) {
    if (focus.focused !== undefined) shell.input(focus.focused, data);
  }

  function focusedUsesApplicationCursor(): boolean {
    const terminal = focus.focused === undefined ? undefined : terminals.get(focus.focused);
    return terminal?.modes.applicationCursorKeysMode ?? false;
  }

  function chooseTextSize(size: TextSize) {
    textSize = size;
    rememberTextSize(size);
  }

  function chooseSlideList(list: SlideList) {
    slideList = list;
    rememberSlideList(list);
  }

  async function logOutHere() {
    menuOpen = false;
    if (await shell.logOut(logOut)) loginEnded();
  }

  function loginEnded() {
    forgetFolders();
    onLoggedOut();
  }
</script>

<div
  class="shell"
  bind:this={root}
  style:--dock-height="{dockHeight}px"
  style:--terminal-font-size={asRem(textSize)}
>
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
        onRun={run}
        onPutBack={putBack}
        onCopy={copy}
        onReading={() => (composerFolded = true)}
        onFocusedEnded={focusedEnded}
        onPickWord={pickWord}
        onFound={() => composer.closeSuggestions()}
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
    {#if wordPick.current}
      <PickedWordRow
        word={wordPick.current}
        onPress={() => wordPick.finishWaiting()}
        onAdd={(text) => void addToLine(text)}
        onCopy={(text) => void copyPicked(text)}
        onClose={() => void closeRow()}
      />
    {/if}
    <div class="composer-slot" hidden={focus.focused !== undefined}>
      <Composer
        bind:this={composer}
        bind:line={shell.composerLine}
        bind:folded={composerFolded}
        cwd={shell.session?.cwd ?? ""}
        home={shell.target?.facts?.home}
        disabled={!shell.canRun}
        session={shell.sessionId}
        savedLines={shell.savedLines}
        pickedWord={wordPick.current}
        {slideList}
        {panelBody}
        commandNames={shell.target?.facts?.commandNames}
        complete={(request) => shell.complete(request)}
        searchHistory={(query, limit) => shell.searchHistory(query, limit)}
        onRun={run}
        onSave={(line) => void shell.saveCommand(line)}
        onForget={(line) => void shell.forgetCommand(line)}
        onPanelBody={rememberPanelBody}
      />
    </div>
  </div>
  <MenuDrawer
    {shell}
    open={menuOpen}
    {buildId}
    {textSize}
    onTextSize={chooseTextSize}
    {slideList}
    onSlideList={chooseSlideList}
    onClose={() => (menuOpen = false)}
    onLogOut={logOutHere}
  />
  <FileExplorer
    {shell}
    open={filesOpen}
    onRun={run}
    onClose={() => (filesOpen = false)}
    onAddWord={addPath}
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

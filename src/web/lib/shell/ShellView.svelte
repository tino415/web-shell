<script lang="ts">
  import type { Terminal } from "@xterm/xterm";
  import { tick, untrack, type Snippet } from "svelte";
  import type { BlockId } from "../../../shared/protocol";
  import BlockList from "../blocks/BlockList.svelte";
  import Composer from "../composer/Composer.svelte";
  import type { Connection } from "../connection/connection";
  import type { BlockFocus } from "../keys/block-focus.svelte";
  import KeyBar from "../keys/KeyBar.svelte";
  import { textIsSelected } from "../output/text-is-selected";
  import { WordPick, type TappedWord } from "../output/word-pick.svelte";
  import type { SlideList } from "../picker/slide-list";
  import { recallPanelBody, rememberPanelBody } from "../swipe/panel-body";
  import type { TerminalLook } from "../terminal/terminal-look";
  import ConnectionRows from "./ConnectionRows.svelte";
  import PickedWordRow from "./PickedWordRow.svelte";
  import type { ShellState } from "./shell-state.svelte";

  interface Props {
    shell: ShellState;
    focus: BlockFocus;
    connection: Connection;
    look: TerminalLook | undefined;
    slideList: SlideList;
    shown: boolean;
    heightGainedByFocus: number;
    messages?: Snippet;
  }

  let { shell, focus, connection, look, slideList, shown, heightGainedByFocus, messages }: Props =
    $props();

  const terminals = new Map<BlockId, Terminal>();
  const wordPick = new WordPick();
  const panelBody = recallPanelBody();

  let composer: Composer;
  let blockList = $state<BlockList>();
  let composerFolded = $state(false);
  let dockHeight = $state(0);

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

  export function run(line: string) {
    wordPick.close();
    void shell.run(line);
  }

  export function showBlock(blockId: BlockId) {
    blockList?.showBlock(blockId);
  }

  export function addPath(raw: string): boolean {
    const added = composer.addWord(raw);
    if (added) showComposer();
    else tellNotAdded("path");
    return added;
  }

  export function reloadRecent() {
    composer.reloadRecent();
  }

  export function takeFocus() {
    const mayOpenKeyboard = !matchMedia("(pointer: coarse)").matches;
    if (focus.focused === undefined) composer.takeFocus({ mayOpenKeyboard });
    else if (mayOpenKeyboard) terminals.get(focus.focused)?.focus();
  }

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
    takeFocus();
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

  export function putBack(line: string) {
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
</script>

<div class={["view", { away: !shown }]} inert={!shown} style:--dock-height="{dockHeight}px">
  <main class="main">
    {#if look}
      <BlockList
        bind:this={blockList}
        {shell}
        {focus}
        {look}
        {terminals}
        {heightGainedByFocus}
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
    <div class="messages">
      {#if shell.notice}
        <div class="notice" role="status">
          <span>{shell.notice}</span>
          <button type="button" aria-label="Dismiss" onclick={() => shell.dismissNotice()}>
            ✕
          </button>
        </div>
      {/if}
      {@render messages?.()}
    </div>
    <ConnectionRows {shell} {connection} />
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
</div>

<style>
  .view {
    display: grid;
    grid-template-rows: minmax(var(--size-tap), 1fr) minmax(0, auto);
    min-inline-size: 0;
    min-block-size: 0;
  }

  .away {
    visibility: hidden;
    content-visibility: hidden;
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

  .messages {
    position: absolute;
    inset-block-end: calc(100% + var(--space-2));
    inset-inline: var(--space-2);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .notice {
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

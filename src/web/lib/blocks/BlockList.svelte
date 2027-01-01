<script lang="ts">
  import type { Terminal } from "@xterm/xterm";
  import { tick, untrack } from "svelte";
  import type { BlockId } from "../../../shared/protocol";
  import type { BlockFocus } from "../keys/block-focus.svelte";
  import { sequenceForPagerKey } from "../keys/key-sequences";
  import type { TappedWord } from "../output/word-pick.svelte";
  import type { ShellState } from "../shell/shell-state.svelte";
  import type { TerminalLook } from "../terminal/terminal-look";
  import { terminalSizeFor } from "../terminal/terminal-size";
  import type { ClientBlock } from "./block-store.svelte";
  import BlockView, { type BlockHandlers } from "./BlockView.svelte";

  interface Props {
    shell: ShellState;
    focus: BlockFocus;
    look: TerminalLook;
    terminals: Map<BlockId, Terminal>;
    heightGainedByFocus: number;
    onRun(line: string): void;
    onPutBack(line: string): void;
    onCopy(text: string, what: string): void;
    onReading(): void;
    onFocusedEnded(): void;
    onPickWord(tapped: TappedWord, onPicked: () => void): void;
    onFound(): void;
  }

  let {
    shell,
    focus,
    look,
    terminals,
    heightGainedByFocus,
    onRun,
    onPutBack,
    onCopy,
    onReading,
    onFocusedEnded,
    onPickWord,
    onFound,
  }: Props = $props();

  let scroller: HTMLElement;
  let content: HTMLDivElement;
  let blockViews: HTMLElement;
  let measureCell: HTMLSpanElement;
  let stuckToBottom = $state(true);
  let lastScrollByUserAt = -Infinity;
  let touchedAt = { x: 0, y: 0 };
  let now = $state(Date.now());

  const blocks = $derived(shell.blocks.blocks);
  const anyRunning = $derived(blocks.some((block) => block.isRunning));
  const home = $derived(shell.target?.facts?.home);
  const userScrollGraceMs = 800;
  const roomForTheJumpButtonPx = 56;
  const scrollKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

  $effect(() => {
    if (!anyRunning) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  $effect(() => {
    const observer = new ResizeObserver(() => {
      if (stuckToBottom) scrollToBottom();
    });
    observer.observe(content);
    return () => observer.disconnect();
  });

  $effect(() => {
    const passive = { passive: true };
    scroller.addEventListener("wheel", scrollByWheel, passive);
    scroller.addEventListener("touchstart", rememberTouch, passive);
    scroller.addEventListener("touchmove", scrollByTouch, passive);
    scroller.addEventListener("pointerdown", scrollByScrollbar);
    scroller.addEventListener("keydown", scrollByKey);
    return () => {
      scroller.removeEventListener("wheel", scrollByWheel);
      scroller.removeEventListener("touchstart", rememberTouch);
      scroller.removeEventListener("touchmove", scrollByTouch);
      scroller.removeEventListener("pointerdown", scrollByScrollbar);
      scroller.removeEventListener("keydown", scrollByKey);
    };
  });

  $effect(() => {
    const observer = new ResizeObserver(() => {
      fitTerminalsToList();
      if (isAtBottom()) stuckToBottom = true;
      if (stuckToBottom) scrollToBottom();
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  });

  $effect(() => {
    void shell.sessionId;
    untrack(jumpToLatest);
  });

  $effect(() => {
    void look.fontSize;
    void look.fontFamily;
    void heightGainedByFocus;
    fitTerminalsToList();
  });

  $effect(() => {
    const ended = blocks.filter((block) => !block.isRunning).map((block) => block.id);
    untrack(() => endBlocks(ended));
  });

  export function showBlock(blockId: BlockId) {
    const position = blocks.findIndex(({ id }) => id === blockId);
    void keepInView(() => blockViews.children[position]?.getBoundingClientRect());
  }

  function endBlocks(ended: BlockId[]) {
    const { focused } = focus;
    ended.forEach((id) => focus.blockEnded(id));
    if (focused === undefined || !shell.blocks.hasEnded(focused)) return;
    focus.blockEnded(focused);
    onFocusedEnded();
  }

  function fitTerminalsToList() {
    const cell = measureCell.getBoundingClientRect();
    const style = getComputedStyle(content);
    const padding = parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd);
    const fitted = terminalSizeFor({
      width: content.clientWidth - padding - blockPadding(),
      height: scroller.clientHeight + heightGainedByFocus,
      cellWidth: cell.width / measureCell.textContent!.length,
      cellHeight: cell.height,
    });
    const fullScreen = focus.fullScreen?.blockId;
    if (fullScreen === undefined) return shell.setTerminalSize(fitted, new Set());
    const rowsOfTheCoveredBlocks = shell.terminalSize.rows;
    shell.setTerminalSize({ ...fitted, rows: rowsOfTheCoveredBlocks }, new Set([fullScreen]));
  }

  function blockPadding(): number {
    return 2 * parseFloat(getComputedStyle(content).getPropertyValue("--space-3"));
  }

  function onScroll() {
    if (isAtBottom()) stuckToBottom = true;
    else if (userIsScrolling()) leaveTheLatest();
  }

  function leaveTheLatest() {
    if (!stuckToBottom) return;
    stuckToBottom = false;
    onReading();
  }

  function isAtBottom(): boolean {
    return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 8;
  }

  function userIsScrolling(): boolean {
    return performance.now() - lastScrollByUserAt < userScrollGraceMs;
  }

  function scrollByUser(event: Event) {
    if (!isInSheet(event.target)) lastScrollByUserAt = performance.now();
  }

  function isInSheet(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest("dialog") !== null;
  }

  function scrollByWheel(event: WheelEvent) {
    if (!isSideways(event.deltaX, event.deltaY)) scrollByUser(event);
  }

  function rememberTouch(event: TouchEvent) {
    touchedAt = pointOf(event);
  }

  function scrollByTouch(event: TouchEvent) {
    const { x, y } = pointOf(event);
    if (!isSideways(x - touchedAt.x, y - touchedAt.y)) scrollByUser(event);
  }

  function pointOf(event: TouchEvent): { x: number; y: number } {
    const touch = event.touches[0]!;
    return { x: touch.clientX, y: touch.clientY };
  }

  function isSideways(across: number, down: number): boolean {
    return Math.abs(across) > Math.abs(down);
  }

  function scrollByScrollbar(event: PointerEvent) {
    if (event.target === scroller) scrollByUser(event);
  }

  function scrollByKey(event: KeyboardEvent) {
    const scrolls = scrollKeys.has(event.key) || (event.key === " " && !takesSpace(event.target));
    if (scrolls && !event.defaultPrevented) scrollByUser(event);
  }

  function takesSpace(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest("button, textarea") !== null;
  }

  function scrollToBottom() {
    scroller.scrollTop = scroller.scrollHeight;
  }

  function jumpToLatest() {
    stuckToBottom = true;
    scrollToBottom();
  }

  async function keepInView(boxOf: () => DOMRect | undefined) {
    await tick();
    if (stuckToBottom) scrollToBottom();
    const box = boxOf();
    if (box === undefined || isInView(box)) return;
    stuckToBottom = false;
    scroller.scrollTop += box.top - topClearOfTheJumpButton(box);
  }

  async function showWhatWasFound(boxOf: () => DOMRect | undefined) {
    onFound();
    const wasAtTheLatest = stuckToBottom;
    await keepInView(boxOf);
    if (wasAtTheLatest && !stuckToBottom) onReading();
  }

  function isInView(box: DOMRect): boolean {
    const view = scroller.getBoundingClientRect();
    const coveredBelow = stuckToBottom ? 0 : roomForTheJumpButtonPx;
    return box.top >= view.top && box.bottom <= view.bottom - coveredBelow;
  }

  function topClearOfTheJumpButton(box: DOMRect): number {
    const view = scroller.getBoundingClientRect();
    const roomAround = view.height - roomForTheJumpButtonPx - box.height;
    return view.top + Math.max(0, roomAround / 2);
  }

  function handlersFor(block: ClientBlock): BlockHandlers {
    const id = block.id;
    return {
      interrupt: () => shell.interrupt(id),
      runAgain: () => onRun(block.summary.line),
      putBack: () => onPutBack(block.summary.line),
      copy: onCopy,
      remove: () => void shell.removeBlock(id),
      toggleSaved: () => {
        const line = block.summary.line;
        if (shell.savedLines.includes(line)) void shell.forgetCommand(line);
        else void shell.saveCommand(line);
      },
      toggleFullScreen: () => {
        const leaving = focus.isFullScreen(id);
        focus.toggleFullScreen(id);
        if (leaving) shell.resizeBlock(id, shell.terminalSize);
      },
      typed: (data, held) => shell.input(id, focus.typed(data, held)),
      composed: (unsent, held) => {
        const chord = focus.chordIn(unsent, held);
        if (chord !== undefined) shell.input(id, chord);
        return chord !== undefined;
      },
      focus: () => focus.focus(id),
      alternateScreen: (active) => {
        if (shell.blocks.hasEnded(id)) return;
        const wasFullScreen = focus.isFullScreen(id);
        focus.alternateScreen(id, active);
        if (wasFullScreen && !focus.isFullScreen(id)) shell.resizeBlock(id, shell.terminalSize);
      },
      fitted: (size) => {
        if (focus.isFullScreen(id)) shell.resizeBlock(id, size);
      },
      terminalReady: (terminal) => {
        if (terminal) terminals.set(id, terminal);
        else terminals.delete(id);
      },
      pagerKey: (key) => {
        const applicationCursor = terminals.get(id)?.modes.applicationCursorKeysMode ?? false;
        shell.input(id, sequenceForPagerKey(key, applicationCursor));
      },
      pickWord: (tapped) => onPickWord(tapped, () => void keepInView(() => tapped.box())),
      bringIntoView: (boxOf) => void showWhatWasFound(boxOf),
    };
  }
</script>

<div class="list" bind:this={scroller} onscroll={onScroll}>
  <span class="measure" bind:this={measureCell} aria-hidden="true">
    WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW
  </span>
  <div class="content" bind:this={content}>
    {#if blocks.length === 0}
      <p class="empty">
        {shell.isConnected
          ? "Nothing has run here yet."
          : "Not connected: the blocks show once the shell connects."}
      </p>
    {/if}
    <section class="blocks" aria-label="Blocks" bind:this={blockViews}>
      {#each blocks as block (block.id)}
        <BlockView
          {block}
          {look}
          {home}
          {now}
          columns={shell.terminalSize.cols}
          focused={focus.focused === block.id}
          fullScreen={focus.isFullScreen(block.id)}
          saved={shell.savedLines.includes(block.summary.line)}
          handlers={handlersFor(block)}
        />
      {/each}
    </section>
  </div>
  {#if !stuckToBottom}
    <button type="button" class="latest" onclick={jumpToLatest}>Jump to the latest</button>
  {/if}
</div>

<style>
  .list {
    min-block-size: 0;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .content {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    min-block-size: 100%;
    padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
  }

  .measure {
    position: absolute;
    visibility: hidden;
    white-space: pre;
    font-family: var(--font-mono);
    font-size: var(--terminal-font-size);
    line-height: normal;
    pointer-events: none;
  }

  .empty {
    margin: auto;
    padding: var(--space-4);
    color: var(--color-muted);
    text-align: center;
  }

  .latest {
    position: sticky;
    inset-block-end: var(--space-2);
    display: block;
    margin: 0 auto;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    box-shadow: 0 4px 12px rgb(0 0 0 / 0.25);
    cursor: pointer;
  }
</style>

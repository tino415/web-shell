<script lang="ts" module>
  import type { Terminal } from "@xterm/xterm";
  import type { TerminalSize } from "../../../shared/protocol";
  import type { PagerKey } from "../keys/key-sequences";
  import type { TappedWord } from "../output/word-pick.svelte";

  export interface BlockHandlers {
    interrupt(): void;
    runAgain(): void;
    putBack(): void;
    copy(text: string, what: string): void;
    remove(): void;
    toggleFullScreen(): void;
    typed(data: string, held: string): void;
    composed(unsent: string, held: string): boolean;
    focus(): void;
    alternateScreen(active: boolean): void;
    fitted(size: TerminalSize): void;
    terminalReady(terminal: Terminal | undefined): void;
    pagerKey(key: PagerKey): void;
    toggleSaved(): void;
    pickWord(tapped: TappedWord): void;
    bringIntoView(boxOf: () => DOMRect | undefined): void;
  }
</script>

<script lang="ts">
  import { tick, untrack } from "svelte";
  import { formatDuration } from "../../../shared/duration";
  import { shortPath } from "../../../shared/short-path";
  import PagerKeys from "../keys/PagerKeys.svelte";
  import type { FoundText } from "../output/find-in-output";
  import { longestLineOf } from "../output/longest-line";
  import LiveTerminal from "../terminal/LiveTerminal.svelte";
  import type { TerminalLook } from "../terminal/terminal-look";
  import BlockActions, { type BlockAction } from "./BlockActions.svelte";
  import { exitMark } from "./block-format";
  import type { ClientBlock } from "./block-store.svelte";
  import FindInOutput from "./FindInOutput.svelte";
  import StaticOutput from "./StaticOutput.svelte";
  import { fitsSavedCommands } from "../composer/line-limit";

  interface Props {
    block: ClientBlock;
    look: TerminalLook;
    home: string | undefined;
    now: number;
    columns: number;
    focused: boolean;
    fullScreen: boolean;
    saved: boolean;
    handlers: BlockHandlers;
  }

  let { block, look, home, now, columns, focused, fullScreen, saved, handlers }: Props = $props();

  const summary = $derived(block.summary);
  const mark = $derived(exitMark(summary.state));
  const duration = $derived(
    summary.state.status === "running"
      ? formatDuration(now - summary.startedAt)
      : formatDuration(summary.state.endedAt - summary.startedAt),
  );
  const startedRunning = untrack(() => block.isRunning);
  const showsLiveTerminal = $derived(
    block.rendered === undefined && (block.isRunning || startedRunning),
  );

  let liveText = $state<() => string>(() => "");

  let unwrapped = $state(false);
  let blockActions: BlockActions;
  let unwrapButton = $state<HTMLButtonElement>();
  const longestLine = $derived(block.rendered ? longestLineOf(block.rendered.lines) : 0);
  const wraps = $derived(longestLine > columns);
  const offersUnwrap = $derived(unwrapped || wraps);

  $effect.pre(() => {
    const focusWouldBeLost =
      !offersUnwrap && unwrapButton !== undefined && document.activeElement === unwrapButton;
    if (focusWouldBeLost) blockActions.focusToggle();
  });

  let finding = $state(false);
  let textToFind = $state("");
  let staticOutput = $state.raw<StaticOutput>();
  const findableOutput = $derived(
    block.rendered && block.rendered.lines.length > 0 ? block.rendered : undefined,
  );

  const quietBeforePagerKeysMs = 1000;
  const running = $derived(block.isRunning);
  let quiet = $state(false);
  const offersPagerKeys = $derived(running && quiet && !fullScreen && !focused);

  $effect(() => {
    if (!running) return;
    return watchForQuiet(block, quietBeforePagerKeysMs, (isQuiet) => (quiet = isQuiet));
  });

  const savingActions = $derived<BlockAction[]>(
    saved
      ? [{ label: "Remove from saved", run: handlers.toggleSaved }]
      : fitsSavedCommands(summary.line)
        ? [{ label: "Save command", run: handlers.toggleSaved }]
        : [],
  );
  const actions = $derived<BlockAction[]>([
    { label: "Run again", run: handlers.runAgain },
    { label: "Edit in the composer", run: handlers.putBack },
    { label: "Copy the command", run: () => handlers.copy(summary.line, "the command") },
    {
      label: "Copy the output",
      run: () => handlers.copy(block.rendered?.text ?? liveText(), "the output"),
    },
    ...(findableOutput ? [{ label: "Find in the output", run: openFind }] : []),
    ...(block.isRunning
      ? [
          {
            label: fullScreen ? "Leave full screen" : "Full screen",
            run: handlers.toggleFullScreen,
          },
        ]
      : [...savingActions, { label: "Remove", run: handlers.remove }]),
  ]);

  function openFind() {
    finding = true;
  }

  async function showFoundText(text: FoundText) {
    finding = false;
    const isShown = await staticOutput?.reveal(text);
    if (isShown) handlers.bringIntoView(() => staticOutput?.boxOfFoundText());
  }

  async function closeFind() {
    if (!finding) return;
    finding = false;
    await tick();
    if (!finding) blockActions?.focusToggle();
  }

  function terminalReady(terminal: Terminal | undefined) {
    liveText = terminal ? () => textOf(terminal) : () => "";
    handlers.terminalReady(terminal);
  }

  function watchForQuiet(
    watched: ClientBlock,
    quietMs: number,
    onQuiet: (quiet: boolean) => void,
  ): () => void {
    let timer = setTimeout(() => onQuiet(true), quietMs);
    const stopListening = watched.onOutput(() => {
      clearTimeout(timer);
      onQuiet(false);
      timer = setTimeout(() => onQuiet(true), quietMs);
    });
    return () => {
      clearTimeout(timer);
      stopListening();
      onQuiet(false);
    };
  }

  function textOf(terminal: Terminal): string {
    const buffer = terminal.buffer.normal;
    const lines: string[] = [];
    for (let row = 0; row < buffer.length; row++) {
      const line = buffer.getLine(row);
      if (!line) continue;
      const text = line.translateToString(true);
      if (line.isWrapped && lines.length > 0) lines[lines.length - 1] += text;
      else lines.push(text);
    }
    return lines.join("\n").trimEnd();
  }
</script>

<article
  class={[
    "block",
    { running: block.isRunning, failed: mark.kind === "failed", focused, fullscreen: fullScreen },
  ]}
  aria-label={summary.line}
>
  <header class="head">
    <div class="what">
      <p class="cwd" title={summary.cwd}>{shortPath(summary.cwd, home, 48)}</p>
      <p class="line"><span class="prompt" aria-hidden="true">$</span> {summary.line}</p>
    </div>
    <div class="status" role="status" aria-label="Status">
      {#if mark.kind === "running"}
        <span class="spinner" aria-hidden="true"></span>
        <span>Running {duration}</span>
      {:else if mark.kind === "succeeded"}
        <span class="ok" aria-label="exit 0">✓</span>
        <span>{duration}</span>
      {:else}
        <span class="code" aria-label={mark.spoken}>{mark.text}</span>
        <span>{duration}</span>
      {/if}
    </div>
    <div class="controls">
      {#if block.isRunning}
        <button type="button" class="control" onclick={handlers.interrupt} aria-label="Interrupt">
          <span aria-hidden="true">■</span>
        </button>
        <button
          type="button"
          class="control"
          aria-pressed={fullScreen}
          aria-label={fullScreen ? "Leave full screen" : "Full screen"}
          onclick={handlers.toggleFullScreen}
        >
          <span aria-hidden="true">{fullScreen ? "⤡" : "⤢"}</span>
        </button>
      {/if}
      {#if offersUnwrap}
        <button
          type="button"
          class="control unwrap"
          bind:this={unwrapButton}
          aria-pressed={unwrapped}
          aria-label={unwrapped ? "Wrap long lines" : "Unwrap long lines"}
          onclick={() => (unwrapped = !unwrapped)}
        >
          <span aria-hidden="true">&harr;&#xFE0E;</span>
        </button>
      {/if}
      <BlockActions bind:this={blockActions} {actions} line={summary.line} />
    </div>
  </header>

  <section class="body" aria-label="Output">
    {#if block.outputIsCut}
      <p class="cut">Output cut: only the end was kept.</p>
    {/if}
    {#if showsLiveTerminal}
      <LiveTerminal
        {block}
        {look}
        {fullScreen}
        {focused}
        onTyped={handlers.typed}
        onComposed={handlers.composed}
        onFocus={handlers.focus}
        onAlternateScreen={handlers.alternateScreen}
        onFitted={handlers.fitted}
        onReady={terminalReady}
      />
    {:else if block.rendered && block.rendered.lines.length > 0}
      <StaticOutput
        bind:this={staticOutput}
        output={block.rendered}
        {unwrapped}
        onPickWord={handlers.pickWord}
      />
    {/if}
  </section>
  {#if offersPagerKeys}
    <PagerKeys onKey={handlers.pagerKey} />
  {/if}
  {#if finding && findableOutput}
    <FindInOutput
      output={findableOutput}
      bind:query={textToFind}
      onPick={showFoundText}
      onClose={closeFind}
    />
  {/if}
</article>

<style>
  .block {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3) var(--space-3);
    border-block-end: 1px solid var(--color-border);
    background: var(--color-bg);
  }

  .block.focused {
    box-shadow: inset 3px 0 0 var(--color-accent);
  }

  .block.fullscreen {
    position: absolute;
    inset: 0 0 var(--dock-height, 0px) 0;
    z-index: 20;
    padding-block-start: calc(var(--space-2) + env(safe-area-inset-top));
    padding-inline: calc(var(--space-2) + env(safe-area-inset-left))
      calc(var(--space-2) + env(safe-area-inset-right));
    border: 0;
    box-shadow: none;
  }

  .head {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    min-inline-size: 0;
  }

  .what {
    flex: 1 1 auto;
    min-inline-size: 0;
  }

  .cwd {
    margin: 0;
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .line {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .prompt {
    color: var(--color-accent);
  }

  .fullscreen .cwd,
  .fullscreen .status {
    display: none;
  }

  .fullscreen .head {
    align-items: center;
  }

  .fullscreen .line {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .status {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: var(--space-1);
    min-block-size: var(--size-tap);
    color: var(--color-muted);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .ok {
    color: var(--color-ok);
    font-weight: 700;
  }

  .code {
    padding: 0 var(--space-1);
    border-radius: 4px;
    background: var(--color-fail);
    color: var(--color-bg);
    font-family: var(--font-mono);
    font-weight: 700;
  }

  .spinner {
    inline-size: 0.75rem;
    block-size: 0.75rem;
    border: 2px solid var(--color-accent);
    border-inline-end-color: transparent;
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }

  @keyframes spin {
    to {
      transform: rotate(1turn);
    }
  }

  .controls {
    display: flex;
    flex: 0 0 auto;
  }

  .control {
    inline-size: var(--size-tap);
    block-size: var(--size-tap);
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-muted);
    font: inherit;
    cursor: pointer;
  }

  .control:hover {
    background: var(--color-raised);
    color: var(--color-text);
  }

  .unwrap[aria-pressed="true"] {
    background: var(--color-raised);
    color: var(--color-accent);
  }

  .running .control:first-child {
    color: var(--color-fail);
  }

  .body {
    min-inline-size: 0;
  }

  .fullscreen .body {
    flex: 1 1 auto;
    min-block-size: 0;
  }

  .fullscreen .cut {
    display: none;
  }

  .cut {
    margin: 0 0 var(--space-1);
    color: var(--color-warn);
    font-size: 0.8125rem;
  }

  @media (width < 720px) {
    .fullscreen .body {
      order: -1;
    }
  }
</style>

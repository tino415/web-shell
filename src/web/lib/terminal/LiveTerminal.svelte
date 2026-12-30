<script lang="ts">
  import { FitAddon } from "@xterm/addon-fit";
  import { Terminal } from "@xterm/xterm";
  import { onMount, untrack } from "svelte";
  import type { TerminalSize } from "../../../shared/protocol";
  import type { ClientBlock } from "../blocks/block-store.svelte";
  import type { TerminalLook } from "./terminal-look";
  import { ComposedText, type TakeUnsent } from "./composed-text";
  import { rowsInUse } from "./rows-in-use";

  interface Props {
    block: ClientBlock;
    look: TerminalLook;
    fullScreen: boolean;
    focused: boolean;
    onTyped(data: string, held: string): void;
    onComposed: TakeUnsent;
    onFocus(): void;
    onAlternateScreen(active: boolean): void;
    onFitted(size: TerminalSize): void;
    onReady(terminal: Terminal | undefined): void;
  }

  let {
    block,
    look,
    fullScreen,
    focused,
    onTyped,
    onComposed,
    onFocus,
    onAlternateScreen,
    onFitted,
    onReady,
  }: Props = $props();

  let host: HTMLDivElement;
  let terminal = $state.raw<Terminal | undefined>(undefined);
  let fit: FitAddon | undefined;
  let usedRows = $state(1);
  let cursorRow = $state(0);
  let rowHeight = $state(0);

  const shownRows = $derived.by(() => {
    if (!terminal) return 1;
    if (fullScreen) return terminal.rows;
    return Math.min(terminal.rows, Math.max(usedRows, focused ? cursorRow + 1 : 1));
  });

  onMount(() => {
    const created = new Terminal({
      cols: block.summary.size.cols,
      rows: block.summary.size.rows,
      fontFamily: look.fontFamily,
      fontSize: look.fontSize,
      theme: look.theme,
      scrollback: 5000,
      allowProposedApi: true,
    });
    fit = new FitAddon();
    created.loadAddon(fit);
    created.open(host);
    const measureAfterWrite = () => measure(created);
    let replaying = true;
    created.write(block.receivedData, () => {
      replaying = false;
      measure(created);
    });
    const stopListening = block.onOutput((data) => created.write(data, measureAfterWrite));
    const composed = new ComposedText(created.textarea!, onComposed);
    created.onData((data) => {
      if (!replaying && !composed.isDropping) onTyped(data, composed.heldPartOf(data));
    });
    created.buffer.onBufferChange((buffer) => {
      onAlternateScreen(buffer.type === "alternate");
      measure(created);
    });
    created.onRender(() => (rowHeight = measureRowHeight(created)));
    created.textarea?.addEventListener("focus", () => {
      if (!composed.isDropping) onFocus();
    });
    created.textarea?.setAttribute("aria-label", `Input for ${block.summary.line}`);
    terminal = created;
    onReady(created);
    return () => {
      stopListening();
      onReady(undefined);
      created.dispose();
    };
  });

  $effect(() => {
    const { cols, rows } = block.summary.size;
    if (terminal && (terminal.cols !== cols || terminal.rows !== rows)) {
      terminal.resize(cols, rows);
      measure(terminal);
    }
  });

  $effect(() => {
    if (terminal) terminal.options.theme = look.theme;
  });

  $effect(() => {
    if (!terminal) return;
    terminal.options.fontSize = look.fontSize;
    if (fullScreen) untrack(fitToHost);
  });

  $effect(() => {
    if (focused) terminal?.focus();
  });

  $effect(() => {
    if (!fullScreen || !terminal) return;
    const observer = new ResizeObserver(fitToHost);
    observer.observe(host);
    return () => observer.disconnect();
  });

  function fitToHost() {
    const proposed = fit?.proposeDimensions();
    if (proposed && proposed.cols > 0 && proposed.rows > 0) {
      onFitted({ cols: proposed.cols, rows: proposed.rows });
    }
  }

  function measure(target: Terminal) {
    const buffer = target.buffer.active;
    usedRows = Math.max(usedRows, rowsInUse(buffer, target.rows));
    cursorRow = buffer.cursorY;
  }

  function measureRowHeight(target: Terminal): number {
    const screen = target.element?.querySelector(".xterm-screen");
    return screen ? screen.getBoundingClientRect().height / target.rows : 0;
  }
</script>

<div
  class={["live", { fullscreen: fullScreen }]}
  style:block-size={fullScreen || rowHeight === 0 ? undefined : `${shownRows * rowHeight}px`}
>
  <div class="host" bind:this={host}></div>
</div>

<style>
  .live {
    overflow: hidden;
    min-block-size: 1lh;
    font-size: var(--terminal-font-size);
  }

  .live.fullscreen {
    block-size: 100%;
  }

  .fullscreen .host {
    block-size: 100%;
  }

  .live :global(.xterm) {
    padding: 0;
  }

  .live :global(.xterm-viewport) {
    background-color: transparent !important;
  }
</style>

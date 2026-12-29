<script lang="ts">
  import { untrack } from "svelte";
  import type { BufferView, Editor } from "../kernel/contract";
  import StartScreen from "./StartScreen.svelte";

  interface Props {
    editor: Editor;
    views: Record<string, BufferView>;
    focusWhenShown: boolean;
  }

  let { editor, views, focusWhenShown }: Props = $props();

  let view = $state<object | undefined>(undefined);

  const buffer = $derived(editor.current);
  const View = $derived(buffer === undefined ? undefined : views[buffer.view]);

  $effect(() => {
    const shown = view;
    if (shown !== undefined && untrack(() => focusWhenShown)) focusOf(shown)?.();
  });

  export function focus(): void {
    focusOf(view)?.();
  }

  function focusOf(instance: object | undefined): (() => void) | undefined {
    const focus = (instance as { focus?: unknown } | undefined)?.focus;
    return typeof focus === "function" ? () => focus.call(instance) : undefined;
  }
</script>

<div class="host" data-testid="buffer-host">
  {#if buffer === undefined}
    <StartScreen {editor} />
  {:else if View === undefined}
    <p class="no-view">Nothing can draw {buffer.name} yet: no view is named “{buffer.view}”.</p>
  {:else}
    {#key buffer.id}
      <View bind:this={view} {editor} {buffer} />
    {/key}
  {/if}
</div>

<style>
  .host {
    display: flex;
    flex-direction: column;
    block-size: 100%;
    min-block-size: 0;
    overflow: hidden;
  }

  .host > :global(*) {
    flex: 1 1 auto;
    min-block-size: 0;
  }

  .no-view {
    margin: 0;
    padding: var(--space-4);
    color: var(--color-muted);
  }
</style>

<script lang="ts">
  import type { EditorView } from "@codemirror/view";
  import type { Buffer, Editor } from "../kernel/contract";
  import { TextBuffer } from "./text-buffer.svelte";
  import { viewExtensions } from "./view-extensions";

  let { editor, buffer }: { editor: Editor; buffer: Buffer } = $props();

  let box: HTMLDivElement;
  let view: EditorView | undefined;

  $effect(() => {
    const content = buffer.content;
    if (!(content instanceof TextBuffer)) return;
    view = content.attach(box, viewExtensions(editor, buffer, content));
    return () => {
      content.detach();
      view = undefined;
    };
  });

  $effect(() => {
    const content = buffer.content;
    if (content instanceof TextBuffer) content.setReadOnly(buffer.readOnly);
  });

  $effect(() => {
    const content = buffer.content;
    if (content instanceof TextBuffer) content.setLabel(buffer.name);
  });

  export function focus(): void {
    view?.focus();
  }
</script>

<div class="text-view" bind:this={box} data-testid="text-view"></div>

<style>
  .text-view {
    height: 100%;
    min-height: 0;
    overflow: hidden;
  }
</style>

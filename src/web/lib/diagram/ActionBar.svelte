<script lang="ts">
  import { keepFocus } from "../screen/keep-focus";
  import { act } from "./act";
  import type { Definition, Step, UnreadableText } from "./diagram";
  import type { DiagramController, Selection } from "./diagram-controller.svelte";
  import { isOneLineOfText } from "./one-line";

  interface Action {
    label: string;
    testId: string;
    run: () => unknown;
    look?: "main" | "danger";
    spoken?: string;
    disabled?: boolean;
  }

  let { controller }: { controller: DiagramController } = $props();

  const selection = $derived(controller.selection);
  const actions = $derived(actionsFor(selection));

  const add: Action = {
    label: "+ Add",
    testId: "add",
    look: "main",
    run: () => controller.add(),
  };

  function actionsFor(selected: Selection | undefined): Action[] {
    switch (selected?.kind) {
      case "definition":
        return actionsOfADefinition(selected.definition);
      case "step":
        return actionsOfAStep(selected.step);
      case "unreadable":
        return actionsOfABrokenPart(selected.part);
      default:
        return [add];
    }
  }

  function actionsOfADefinition(definition: Definition): Action[] {
    const keyRow: Action = {
      label: controller.isOnTheKeyRow(definition) ? "Take off key row" : "Put on key row",
      testId: "toggle-key-row",
      run: () => controller.toggleKeyRow(definition),
    };
    return [
      add,
      ...(controller.canStandOnTheKeyRow(definition) ? [keyRow] : []),
      { label: "Rename", testId: "rename-definition", run: () => controller.rename(definition) },
      { label: "Description", testId: "edit-doc", run: () => controller.editDoc(definition) },
      {
        label: "Ask for…",
        testId: "add-parameter",
        run: () => controller.addParameter(definition),
      },
      {
        label: "Delete",
        testId: "delete-definition",
        look: "danger",
        run: () => controller.deletePart(definition),
      },
    ];
  }

  function actionsOfAStep(step: Step): Action[] {
    const edit: Action = {
      label: "Edit text",
      testId: "step-edit",
      run: () => controller.editStep(step),
    };
    return [
      add,
      ...(isOneLineOfText(step.text) ? [edit] : []),
      {
        label: "↑",
        spoken: "Move up",
        testId: "step-up",
        disabled: !controller.canMove(step, -1),
        run: () => controller.moveStep(step, -1),
      },
      {
        label: "↓",
        spoken: "Move down",
        testId: "step-down",
        disabled: !controller.canMove(step, 1),
        run: () => controller.moveStep(step, 1),
      },
      { label: "Only when…", testId: "step-wrap", run: () => controller.wrapInWhen(step) },
      {
        label: "Delete",
        testId: "step-delete",
        look: "danger",
        run: () => controller.deletePart(step),
      },
    ];
  }

  function actionsOfABrokenPart(part: UnreadableText): Action[] {
    const close: Action = {
      label: "Close brackets",
      testId: "close-brackets",
      look: "main",
      run: () => controller.closeBrackets(part),
    };
    const edit: Action = {
      label: "Edit text",
      testId: "edit-unreadable",
      run: () => controller.editUnreadable(part),
    };
    return [
      ...(part.closed === undefined ? [] : [close]),
      ...(isOneLineOfText(part.text) ? [edit] : []),
      { label: "Show in text", testId: "show-text", run: () => controller.showTextOf(part) },
      {
        label: "Delete",
        testId: "delete-unreadable",
        look: "danger",
        run: () => controller.deletePart(part),
      },
    ];
  }
</script>

{#key selection?.kind}
  <div class="bar" data-testid="action-bar" role="toolbar" aria-label="Selection">
    {#each actions as action (action.testId)}
      <button
        type="button"
        class={action.look}
        data-testid={action.testId}
        aria-label={action.spoken}
        disabled={action.disabled}
        onpointerdown={keepFocus}
        onclick={() => act(controller.editor, action.run)}
      >
        {action.label}
      </button>
    {/each}
    {#if selection === undefined}
      <span class="hint">Tap a command or a step to change it</span>
    {/if}
  </div>
{/key}

<style>
  .bar {
    display: flex;
    flex: none;
    gap: var(--space-1);
    padding: var(--space-1) calc(var(--space-1) + env(safe-area-inset-right)) var(--space-1)
      calc(var(--space-1) + env(safe-area-inset-left));
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    background: var(--color-surface);
    border-block-start: 1px solid var(--color-border);
  }

  button {
    flex: none;
    min-inline-size: var(--size-tap);
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    white-space: nowrap;
    touch-action: manipulation;
    user-select: none;
  }

  .main {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
  }

  .danger {
    color: var(--color-fail);
  }

  .hint {
    align-self: center;
    min-inline-size: 0;
    padding-inline: var(--space-2);
    overflow: hidden;
    color: var(--color-muted);
    font-size: 0.8125rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  button:disabled {
    color: var(--color-muted);
  }
</style>

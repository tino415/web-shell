<script lang="ts">
  import type {
    ActiveForm,
    ActiveMinibuffer,
    Candidate,
    Editor,
    FormField,
  } from "../kernel/contract";
  import AnswerInput from "./AnswerInput.svelte";
  import CandidateList from "./CandidateList.svelte";
  import { keepFocus } from "./keep-focus";

  interface Props {
    editor: Editor;
    form: ActiveForm;
    active: ActiveMinibuffer;
  }

  let { editor, form, active }: Props = $props();

  const id = $props.id();
  const controls: (HTMLElement | undefined)[] = $state([]);
  let list: HTMLElement | undefined = $state();
  let roomForTheFields = $state(0);

  const inUse = $derived(form.inUse);
  const wrongInUse = $derived(form.fields[inUse]?.wrong);
  const input = $derived(active.input);
  const marked = $derived(active.selected);
  const folded = $derived(form.fields.filter((field) => isFoldedAway(field)).length);

  $effect(() => controls[inUse]?.focus());

  $effect(() => {
    void [roomForTheFields, wrongInUse, folded];
    bringIntoView(controls[inUse]?.closest(".field"));
  });

  $effect(() => {
    void [input, inUse];
    if (list) list.scrollTop = 0;
  });

  $effect(() => bringIntoView(list?.children[marked]));

  function bringIntoView(element: Element | null | undefined) {
    element?.scrollIntoView?.({ block: "nearest" });
  }

  function isFoldedAway(field: FormField): boolean {
    return form.folded && field.optional;
  }

  function typeInto(index: number, text: string) {
    editor.minibuffer.useField(index);
    editor.minibuffer.setInput(text);
  }

  function pressWithAKey(event: KeyboardEvent, index: number) {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const delta = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
    const button = buttonToPress(event.key, form.fields[index]!);
    if (delta === undefined && !button) return;
    event.preventDefault();
    if (delta !== undefined) editor.minibuffer.moveSelection(delta);
    else if (button) editor.minibuffer.pressButton(index, button.value);
  }

  function buttonToPress(key: string, field: FormField): Candidate | undefined {
    const letsGo = field.optional && (key === "Backspace" || key === "Delete");
    return letsGo
      ? field.buttons?.find(({ value }) => value === field.input)
      : buttonNamed(key, field);
  }

  function buttonNamed(key: string, { buttons = [], input }: FormField): Candidate | undefined {
    if (key.length > 1) return undefined;
    const pressed = buttons.findIndex(({ value }) => value === input);
    const fromTheNextOn = [
      ...buttons.slice(pressed + 1),
      ...buttons.slice(0, Math.max(pressed, 0)),
    ];
    return fromTheNextOn.find(({ value, label = value }) =>
      label.toLowerCase().startsWith(key.toLowerCase()),
    );
  }
</script>

<section class="sheet" data-testid="form" aria-label={form.title}>
  {#if active.candidates.length > 0}
    <div class="names" style:--names={active.candidates.length}>
      <CandidateList
        bind:list
        candidates={active.candidates}
        {marked}
        onPick={(candidate) => editor.minibuffer.pick(candidate)}
      />
    </div>
  {/if}
  <h2 class="title">{form.title}</h2>
  <div class="fields" bind:clientHeight={roomForTheFields}>
    {#each form.fields as field, index (index)}
      {#if !isFoldedAway(field)}
        <div class="field">
          <label
            class="label"
            id="{id}-label-{index}"
            for={field.buttons ? undefined : `${id}-${index}`}
          >
            {field.label}
            {#if field.optional && (field.buttons || field.input !== "")}
              <small class="optional">optional</small>
            {/if}
          </label>
          {#if field.buttons}
            <div
              bind:this={controls[index]}
              class="buttons"
              role="toolbar"
              tabindex="-1"
              aria-labelledby="{id}-label-{index}"
              onfocus={() => editor.minibuffer.useField(index)}
              onkeydown={(event) => pressWithAKey(event, index)}
            >
              {#each field.buttons as button, place (place)}
                <button
                  type="button"
                  class="choice"
                  aria-pressed={button.value === field.input}
                  onpointerdown={keepFocus}
                  onclick={() => editor.minibuffer.pressButton(index, button.value)}
                >
                  {button.label ?? button.value}
                </button>
              {/each}
            </div>
          {:else}
            <AnswerInput
              bind:input={
                () => controls[index] as HTMLInputElement | undefined,
                (element) => (controls[index] = element)
              }
              id="{id}-{index}"
              value={field.input}
              placeholder={field.optional ? "optional" : undefined}
              aria-invalid={field.wrong !== undefined}
              aria-describedby={field.wrong === undefined ? undefined : `${id}-wrong-${index}`}
              onfocus={() => editor.minibuffer.useField(index)}
              onType={(text) => typeInto(index, text)}
            />
          {/if}
          {#if field.wrong !== undefined}
            <p class="wrong" id="{id}-wrong-{index}" role="alert">{field.wrong}</p>
          {/if}
        </div>
      {/if}
    {/each}
    {#if folded > 0}
      <button
        type="button"
        class="folded"
        aria-expanded="false"
        onpointerdown={keepFocus}
        onclick={() => editor.minibuffer.unfold()}
      >
        <span>{folded} more, optional</span>
        <span aria-hidden="true">▾</span>
      </button>
    {/if}
  </div>
  <div class="actions">
    <button
      type="button"
      class="action"
      onpointerdown={keepFocus}
      onclick={() => editor.minibuffer.quit()}
    >
      Cancel
    </button>
    <button
      type="button"
      class="action run"
      aria-disabled={!form.canRun}
      onpointerdown={keepFocus}
      onclick={() => editor.minibuffer.run()}
    >
      Run
    </button>
  </div>
</section>

<style>
  .sheet {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    inline-size: min(100%, 30rem);
    max-block-size: 100%;
    margin-inline: auto;
    overflow-y: auto;
    background: var(--color-surface);
    border-block-start: 1px solid var(--color-border);
  }

  .names {
    --shown-at-least: min(var(--names), 2);
    display: flex;
    flex: 0 100 auto;
    flex-direction: column;
    min-block-size: calc(var(--size-tap) * var(--shown-at-least));
  }

  .title {
    flex: none;
    margin: 0;
    padding: var(--space-2) var(--space-3) var(--space-1);
    font-size: 1rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .fields {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    gap: var(--space-1);
    min-block-size: calc(var(--size-tap) * 1.5);
    padding: var(--space-1) var(--space-3);
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .field {
    display: grid;
    flex: none;
    grid-template-columns: minmax(5.25rem, 28%) minmax(0, 1fr);
    align-items: center;
    column-gap: var(--space-2);
  }

  .label {
    color: var(--color-muted);
    font-size: 0.875rem;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .optional {
    display: block;
    font-size: 0.75rem;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    border-radius: var(--radius);
  }

  .buttons:focus {
    outline: 2px solid var(--color-accent);
    outline-offset: -1px;
  }

  .choice {
    flex: 1 1 0;
    min-inline-size: min-content;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    font-size: 0.875rem;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .choice[aria-pressed="true"] {
    border-color: var(--color-accent);
    color: var(--color-accent);
    box-shadow: inset 0 0 0 1px var(--color-accent);
  }

  .wrong {
    grid-column: 2;
    margin: 0;
    color: var(--color-fail);
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }

  .folded {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    min-block-size: var(--size-tap);
    padding: 0 var(--space-3);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius);
    background: none;
    color: var(--color-muted);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .actions {
    position: sticky;
    inset-block-end: 0;
    display: flex;
    flex: none;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    background: var(--color-surface);
  }

  .action {
    flex: 1 1 0;
    min-block-size: var(--size-tap);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-raised);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }

  .run {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }

  .run[aria-disabled="true"] {
    opacity: 0.45;
  }

  @media (width >= 720px) {
    .sheet {
      border: 1px solid var(--color-border);
      border-block-end: none;
      border-start-start-radius: var(--radius);
      border-start-end-radius: var(--radius);
    }
  }
</style>

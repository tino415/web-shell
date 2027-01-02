<script lang="ts">
  import { tick, untrack } from "svelte";
  import type { BlockId, SessionId } from "../../../shared/protocol";
  import type { AppUpdate } from "../app/app-update.svelte";
  import type { Connection } from "../connection/connection";
  import type { FilesInEditor } from "../files/entry-change.svelte";
  import FileExplorer from "../files/FileExplorer.svelte";
  import type { ThisFolder } from "../files/files-to-manage";
  import type { FolderToOpen } from "../files/folder-to-open";
  import { keyStrokeOfEvent, type BufferView } from "../kernel";
  import { pathOnOneOf } from "../machine/machine-path";
  import { BlockFocus } from "../keys/block-focus.svelte";
  import type { DeviceNotifications } from "../notifications/device-notifications.svelte";
  import type { SlideList } from "../picker/slide-list";
  import BufferHost from "../screen/BufferHost.svelte";
  import EchoArea from "../screen/EchoArea.svelte";
  import FormSheet from "../screen/FormSheet.svelte";
  import { belongsToFocusedControl } from "../screen/keyboard-target";
  import KeyRow from "../screen/KeyRow.svelte";
  import MinibufferSheet from "../screen/MinibufferSheet.svelte";
  import PrefixSheet from "../screen/PrefixSheet.svelte";
  import type { TerminalLook } from "../terminal/terminal-look";
  import type { TextSize } from "../terminal/text-size";
  import ConnectionRows from "./ConnectionRows.svelte";
  import Header from "./Header.svelte";
  import MenuDrawer from "./MenuDrawer.svelte";
  import MenuSheet from "./MenuSheet.svelte";
  import NewVersionToast from "./NewVersionToast.svelte";
  import { isSessionBuffer, type SessionBuffers } from "./session-buffers";
  import type { ShellState } from "./shell-state.svelte";
  import ShellView from "./ShellView.svelte";

  type Panel = "menu" | "settings";

  interface Props {
    shell: ShellState;
    buffers: SessionBuffers;
    awaited: "shell" | "file" | undefined;
    views: Record<string, BufferView>;
    openInEditor(path: string, isStillWanted: () => boolean): Promise<boolean>;
    filesInEditor: FilesInEditor;
    onManage(wanted: ThisFolder): void;
    connection: Connection;
    update: AppUpdate;
    buildId: string;
    look: TerminalLook | undefined;
    textSize: TextSize;
    slideList: SlideList;
    notifications: DeviceNotifications;
  }

  let {
    shell,
    buffers,
    awaited,
    views,
    openInEditor,
    filesInEditor,
    onManage,
    connection,
    update,
    buildId,
    look,
    textSize,
    slideList,
    notifications,
  }: Props = $props();

  const { editor } = untrack(() => buffers);
  const focus = new BlockFocus();
  const echoStaysMs = 6000;

  let shellView: ShellView;
  let host = $state<BufferHost | undefined>(undefined);
  let openPanel = $state<Panel | undefined>();
  let menuOffersNewVersion = $state(false);
  let folder = $state.raw<FolderToOpen | undefined>();
  let touched = $state(false);
  let pageIsVisible = $state(document.visibilityState === "visible");
  let rowHeight = $state(0);
  let screenHeight = $state(0);
  let lowScreenHeight = $state(0);

  const otherBuffer = $derived(isSessionBuffer(editor.current) ? undefined : editor.current);
  const nothingIsOpen = $derived(editor.current === undefined);
  const showsShell = $derived(
    isSessionBuffer(editor.current) || (nothingIsOpen && awaited === "shell"),
  );
  const awaitsAFile = $derived(nothingIsOpen && awaited === "file");
  const sheetOpen = $derived(
    editor.minibuffer.active !== undefined || editor.keys.pending.length > 0,
  );
  const sessionOnScreen = $derived(showsShell && pageIsVisible ? shell.sessionId : undefined);
  const blockHasTheKeys = $derived(showsShell && focus.focused !== undefined);
  const programFillsTheScreen = $derived(showsShell && focus.fullScreen !== undefined);
  const isLowScreen = $derived(screenHeight < lowScreenHeight);
  const showsKeyRow = $derived(!blockHasTheKeys && !isLowScreen);
  const showsToast = $derived(update.ready && !update.putAway && showsKeyRow);
  const newVersionInMenu = $derived(update.ready && !showsToast);
  const echoOverTheSheet = $derived(editor.minibuffer.active !== undefined && editor.echo !== "");
  const echoOverTheShell = $derived(
    showsShell && !sheetOpen && !blockHasTheKeys && editor.echo !== "",
  );
  const echoPasses = $derived(echoOverTheSheet || (echoOverTheShell && !editor.busy));

  $effect(() => {
    void [shell.sessions, shell.targets, shell.sessionId, editor.current, editor.busy];
    untrack(() => buffers.keepInStep());
  });

  $effect(() => {
    if (!echoPasses) return;
    void editor.echo;
    const timer = setTimeout(() => editor.clearEcho(), echoStaysMs);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    const { notice } = shell;
    untrack(() => {
      if (notice !== undefined && !showsShell) editor.message(notice);
    });
  });

  $effect(() => {
    if (!shell.isConnected) return;
    connection.send({ type: "watchSession", sessionId: sessionOnScreen ?? null });
    if (sessionOnScreen !== undefined) void notifications.clearShell(sessionOnScreen);
  });

  let sheetWasOpen = false;
  let focusedBeforeTheSheet: Element | null = null;
  $effect.pre(() => {
    if (sheetOpen && !sheetWasOpen) focusedBeforeTheSheet = document.activeElement;
  });
  $effect(() => {
    const open = sheetOpen;
    if (sheetWasOpen && !open && touched) untrack(focusWhatIsShown);
    sheetWasOpen = open;
  });

  let shellWasShown = true;
  $effect(() => {
    const shown = showsShell;
    if (shown && !shellWasShown && touched) shellView.takeFocus();
    shellWasShown = shown;
  });

  export function openFolder(wanted: FolderToOpen) {
    folder = wanted;
  }

  export async function showShell(sessionId: SessionId) {
    await letGoOfTheSheetAnd(() => {
      folder = undefined;
      openPanel = undefined;
      const buffer = buffers.bufferOf(sessionId);
      if (buffer) return void editor.runCommand("switch-to-buffer", [buffer]);
      focus.release();
      editor.message("That shell is closed.");
    });
  }

  export function openSettings() {
    void letGoOfTheSheetAnd(() => (openPanel = "settings"));
  }

  function runFromAButton(command: string) {
    void editor.runCommand(command, undefined, "button");
  }

  function openMenu() {
    menuOffersNewVersion = newVersionInMenu;
    openPanel = "menu";
  }

  function closePanel(panel: Panel) {
    if (openPanel === panel) openPanel = undefined;
  }

  function focusWhatIsShown() {
    if (!showsShell) host?.focus();
    else if (!isShown(focusedBeforeTheSheet)) shellView.takeFocus();
    else if (focusedBeforeTheSheet instanceof HTMLElement) focusedBeforeTheSheet.focus();
  }

  function isShown(element: Element | null): boolean {
    return element?.isConnected === true && element.closest("dialog:not([open])") === null;
  }

  function pressKey(event: KeyboardEvent) {
    touched = true;
    if (aDialogIsOpen() || programHasTheKeys()) return;
    const taken = commandLineHasTheKeys() ? takesFromTheCommandLine(event) : takes(event);
    if (!taken) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function programHasTheKeys(): boolean {
    return blockHasTheKeys && !sheetOpen;
  }

  function commandLineHasTheKeys(): boolean {
    return showsShell && !sheetOpen;
  }

  function takesFromTheCommandLine(event: KeyboardEvent): boolean {
    if (event.isComposing || event.key === "Escape") return false;
    const isChord = event.ctrlKey || event.altKey || event.metaKey;
    const typesACharacter = !isChord && [...event.key].length === 1;
    return typesACharacter ? editor.keys.offerTypedText(event.key) : isBound(event);
  }

  function takes(event: KeyboardEvent): boolean {
    if (editor.keys.pending.length === 0 && belongsToFocusedControl(event)) return false;
    return isBound(event);
  }

  function isBound(event: KeyboardEvent): boolean {
    const stroke = keyStrokeOfEvent(event);
    return stroke !== undefined && editor.keys.pressFromKeyboard(stroke) === "handled";
  }

  function pressTypedCharacter(event: InputEvent) {
    if (aDialogIsOpen() || programHasTheKeys() || editor.minibuffer.active) return;
    if (!event.cancelable || !event.data) return;
    if (editor.keys.offerTypedText(event.data)) event.preventDefault();
  }

  async function letGoOfTheSheetAnd(open: () => void) {
    editor.keys.cancel();
    if (editor.minibuffer.active) editor.minibuffer.quit();
    await tick();
    open();
  }

  function aDialogIsOpen(): boolean {
    return document.querySelector('dialog[open], [role="dialog"]') !== null;
  }

  export function runInShell(line: string) {
    buffers.showSession();
    shellView.run(line);
  }

  export function insertInShell(line: string) {
    buffers.showSession();
    shellView.putBack(line);
  }

  function addPathFromFiles(raw: string): boolean {
    const added = shellView.addPath(raw);
    if (added) buffers.showSession();
    return added;
  }

  async function openFromFiles(path: string, isStillWanted: () => boolean): Promise<boolean> {
    const named = folder && pathOnOneOf(shell.targets, folder.targetId, path);
    if (named === undefined || !(await openInEditor(named, isStillWanted))) return false;
    folder = undefined;
    await tick();
    host?.focus();
    return true;
  }

  async function manageFromFiles(wanted: ThisFolder) {
    onManage(wanted);
    await tick();
    host?.focus();
  }

  export function reloadRecent() {
    shellView.reloadRecent();
  }

  export function showBlockOfFiles(blockId: BlockId) {
    folder = undefined;
    buffers.showSession();
    shellView.showBlock(blockId);
  }

  function nameApartFromTheKeyBar(row: HTMLElement) {
    row.querySelector('[role="toolbar"]')?.setAttribute("aria-label", "Commands");
  }
</script>

<svelte:document
  onvisibilitychange={() => (pageIsVisible = document.visibilityState === "visible")}
/>
<svelte:window
  onkeydowncapture={pressKey}
  onbeforeinputcapture={pressTypedCharacter}
  onpointerdowncapture={() => (touched = true)}
/>

<div
  class={["screen", { "program-fills-it": programFillsTheScreen }]}
  bind:clientHeight={screenHeight}
>
  <div
    class={["low-screen", { "for-the-composer": showsShell }]}
    aria-hidden="true"
    bind:clientHeight={lowScreenHeight}
  ></div>
  <Header
    {shell}
    otherBuffer={otherBuffer && {
      name: otherBuffer.name,
      mode: editor.modeNamed(otherBuffer.mode)?.label ?? otherBuffer.mode,
      modified: otherBuffer.modified,
    }}
    atStart={nothingIsOpen && !showsShell}
    busy={editor.busy && !editor.minibuffer.active}
    {newVersionInMenu}
    menuOpen={openPanel === "menu"}
    filesOpen={folder !== undefined}
    onMenu={() => letGoOfTheSheetAnd(openMenu)}
    onFiles={() => letGoOfTheSheetAnd(() => runFromAButton("open-folder"))}
    onBuffers={() => letGoOfTheSheetAnd(() => runFromAButton("switch-to-buffer"))}
  />
  <div class={["stage", { "above-the-row": showsKeyRow }]}>
    <ShellView
      bind:this={shellView}
      {shell}
      {focus}
      {connection}
      {look}
      {slideList}
      shown={showsShell}
      heightGainedByFocus={showsKeyRow ? rowHeight : 0}
    >
      {#snippet messages()}
        {#if echoOverTheShell}
          <EchoArea {editor} />
        {/if}
      {/snippet}
    </ShellView>
    {#if !showsShell}
      <main class="buffer">
        {#if awaitsAFile}
          <div></div>
        {:else}
          <BufferHost bind:this={host} {editor} {views} focusWhenShown={touched} />
        {/if}
        <div class="under-the-buffer">
          <EchoArea {editor} />
          <ConnectionRows {shell} {connection} />
        </div>
      </main>
    {/if}
    {#if sheetOpen}
      <div class="sheets" data-keeps-its-touches>
        {#if echoOverTheSheet}
          <EchoArea {editor} />
        {/if}
        {#if editor.minibuffer.form && editor.minibuffer.active}
          <FormSheet {editor} form={editor.minibuffer.form} active={editor.minibuffer.active} />
        {:else if editor.minibuffer.active}
          <MinibufferSheet {editor} active={editor.minibuffer.active} />
        {/if}
        {#if editor.keys.pending.length > 0}
          <PrefixSheet {editor} />
        {/if}
      </div>
    {/if}
  </div>
  {#if showsKeyRow}
    <div
      class="row"
      data-keeps-its-touches
      bind:clientHeight={rowHeight}
      {@attach nameApartFromTheKeyBar}
    >
      <KeyRow {editor} />
      {#if showsToast}
        <NewVersionToast
          onReload={() => runFromAButton("reload-app")}
          onPutAway={() => update.putAwayReady()}
        />
      {/if}
    </div>
  {/if}
</div>
<MenuSheet
  {editor}
  open={openPanel === "menu"}
  offersNewVersion={menuOffersNewVersion}
  onClose={() => closePanel("menu")}
/>
<MenuDrawer
  {shell}
  open={openPanel === "settings" && editor.minibuffer.active === undefined}
  {buildId}
  {textSize}
  {slideList}
  notifications={notifications.state}
  bufferOf={(sessionId) => buffers.bufferOf(sessionId)}
  onCommand={(name, ...args) =>
    editor.runCommand(name, args.length > 0 ? args : undefined, "drawer")}
  onClose={() => closePanel("settings")}
/>
<FileExplorer
  {shell}
  {folder}
  onRun={runInShell}
  onEdit={openFromFiles}
  onClose={() => (folder = undefined)}
  onAddWord={addPathFromFiles}
  {filesInEditor}
  onShowBlock={showBlockOfFiles}
  onManage={manageFromFiles}
  onChanged={reloadRecent}
/>

<style>
  .screen {
    --inset-of-the-last-row: env(safe-area-inset-bottom);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    block-size: 100%;
  }

  .stage {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    min-block-size: 0;
  }

  .stage > :global(*) {
    grid-area: 1 / 1;
  }

  .buffer {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    min-block-size: 0;
  }

  .sheets {
    position: relative;
    z-index: 50;
    pointer-events: none;
  }

  .sheets > :global(*) {
    pointer-events: auto;
  }

  .row {
    position: relative;
    min-inline-size: 0;
  }

  .low-screen {
    position: absolute;
    visibility: hidden;
    block-size: 12rem;
  }

  .low-screen.for-the-composer {
    block-size: 30rem;
  }

  .above-the-row :global(.composer) {
    padding-block-end: 0;
  }

  @media (width < 720px) {
    .screen {
      --inset-of-the-last-row: 0px;
      grid-template-rows: minmax(0, 1fr) auto auto;
      padding-block-start: env(safe-area-inset-top);
    }

    .screen.program-fills-it {
      --inset-of-the-last-row: env(safe-area-inset-bottom);
    }

    .screen.program-fills-it > :global(.header) {
      display: none;
    }

    .screen > :global(.header) {
      grid-row: 3;
    }

    .stage {
      grid-row: 1;
    }

    .row {
      grid-row: 2;
    }
  }
</style>

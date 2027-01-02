<script lang="ts">
  import { onMount, untrack } from "svelte";
  import type { SessionId } from "../../../shared/protocol";
  import { defineAppCommands } from "../app/app-commands";
  import type { AppUpdate } from "../app/app-update.svelte";
  import { fetchAuthState, logOut } from "../auth/auth-api";
  import { openBrowserSocket, websocketUrl } from "../connection/browser-socket";
  import { Connection } from "../connection/connection";
  import { filesFeature } from "../files";
  import { forgetFolders } from "../files/recent-folders";
  import { startEditor, type Editor, type Feature } from "../kernel";
  import { listsFeature } from "../lists";
  import { pathOnOneOf } from "../machine/machine-path";
  import { browserPush } from "../notifications/browser-push";
  import { DeviceNotifications } from "../notifications/device-notifications.svelte";
  import type { NotificationChoice } from "../notifications/notification-choice";
  import { offscreenRenderer } from "../output/output-renderer";
  import { recallSlideList, rememberSlideList, type SlideList } from "../picker/slide-list";
  import { readTerminalLook, type TerminalLook } from "../terminal/terminal-look";
  import type { OpenFile, WhereNow } from "../text/file-commands";
  import { asRem, recallTextSize, rememberTextSize, type TextSize } from "../terminal/text-size";
  import AppScreen from "./AppScreen.svelte";
  import type { FileEditor } from "./file-editor";
  import { filesOnTargets } from "./files-on-targets";
  import { pageTitle } from "./page-title";
  import { keepBuffersWhenPageLeaves, SavedBuffers } from "./saved-buffers";
  import type { SessionBuffers } from "./session-buffers";
  import { browserSessionMemory } from "./session-memory";
  import { editorDidNotLoad, shellFeature } from "./shell-feature";
  import { ShellState } from "./shell-state.svelte";
  import { followVisualViewport } from "./visual-viewport";

  interface Props {
    buildId: string;
    update: AppUpdate;
    tappedShell: SessionId | undefined;
    onLoggedOut(): void;
  }

  let { buildId, update, tappedShell = $bindable(), onLoggedOut }: Props = $props();

  const connection = new Connection({
    url: websocketUrl(location),
    openSocket: openBrowserSocket,
    isLoggedIn: async () => (await fetchAuthState()).loggedIn,
  });
  const shell = new ShellState({
    connection,
    renderer: offscreenRenderer(),
    memory: browserSessionMemory,
    tappedSessionId: untrack(() => tappedShell),
  });
  const notifications = new DeviceNotifications(connection, browserPush);
  const saved = new SavedBuffers();
  const filesInEditor = filesOnTargets({
    nameOf: (targetId, path) => pathOnOneOf(shell.targets, targetId, path),
    openFilesAt,
    whileChangingOnDisk,
  });
  const lists = listsFeature();
  const files = filesFeature({
    shell,
    filesInEditor,
    openInEditor,
    showBlock: (blockId) => screen?.showBlockOfFiles(blockId),
    onChanged: () => screen?.reloadRecent(),
  });
  const app: Feature = {
    name: "app",
    install: async (editor) =>
      defineAppCommands(editor, {
        buildId: untrack(() => buildId),
        reload: () => update.reload(),
        reconnect: () => connection.reconnectNow(),
      }),
  };
  const sessions = shellFeature({
    shell,
    connection,
    onTextSize: chooseTextSize,
    onSlideList: chooseSlideList,
    onNotifications: chooseNotifications,
    onOpenFolder: (folder) => screen?.openFolder(folder),
    onManageFiles: (wanted) => files.manage(wanted),
    onOpenSettings: () => screen?.openSettings(),
    onRunLine: (line) => screen?.runInShell(line),
    onShowOutput: async (shown, shownBefore) =>
      (await fileEditorLoaded)?.showOutput(shown, shownBefore),
    onInsertLine: (line) => screen?.insertInShell(line),
    fileEditorLoaded: async () => (await fileEditorLoaded) !== undefined,
    onLogOut: logOutHere,
    unsavedInBrowser: () => saved.unsaved(),
    onInstalled: (installed) => (buffers = installed),
  });

  let root: HTMLDivElement;
  let screen = $state<AppScreen | undefined>(undefined);
  let buffers = $state.raw<SessionBuffers | undefined>(undefined);
  let fileEditor = $state.raw<FileEditor | undefined>(undefined);
  let fileEditorLoaded: Promise<FileEditor | undefined>;
  let fileIsAwaited = $state(saved.bringOneOnScreen());
  untrack(() => {
    if (!fileIsAwaited) saved.stayOnWhatIsShown();
  });
  let filesCameBack: () => void;
  const filesAreBack = new Promise<void>((resolve) => (filesCameBack = resolve));
  let look = $state.raw<TerminalLook | undefined>(undefined);
  let textSize = $state<TextSize>(recallTextSize());
  let slideList = $state<SlideList>(recallSlideList());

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
    fileEditorLoaded = startEditor({ session: saved, writeClipboard }, [
      lists,
      files,
      sessions,
      app,
    ]).then(loadFileEditor);
    const keepBuffers = () => buffers?.editor.keepSession();
    const stopKeeping = keepBuffersWhenPageLeaves({ keepSession: keepBuffers });
    const stopFollowingLogOut = saved.followLogOutInAnotherTab();
    const stopFollowingOtherTabs = notifications.followOtherTabs();
    return () => {
      keepBuffers();
      stopKeeping();
      stopFollowingLogOut();
      stopFollowingOtherTabs();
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
    if (shell.isConnected) untrack(() => void notifications.keepOn());
  });

  $effect(() => {
    if (tappedShell === undefined || !screen || !shell.sessionsAreCurrent) return;
    void screen.showShell(tappedShell);
    tappedShell = undefined;
  });

  $effect(() => {
    document.title = pageTitle(shell.session?.cwd, shell.target?.facts?.home);
  });

  const canReadFiles = $derived(shell.isConnected && shell.targets.length > 0);

  let restored = false;
  $effect(() => {
    if (restored || !fileEditor || (saved.hasBuffers() && !canReadFiles)) return;
    restored = true;
    void restoreFiles();
  });

  let initFileHadItsStart = false;
  $effect(() => {
    if (initFileHadItsStart || !fileEditor || !canReadFiles) return;
    initFileHadItsStart = true;
    void fileEditor.loadInitFile().then((start) => (initFileHadItsStart = start !== "unreachable"));
  });

  $effect(() => {
    const somethingElseOpens = buffers?.editor.current !== undefined || shell.startingOn.size > 0;
    if (fileIsAwaited && somethingElseOpens) saved.stayOnWhatIsShown();
  });

  const awaited = $derived.by(() => {
    if (shell.awaitedSessionId !== undefined) return "shell";
    return fileIsAwaited ? "file" : undefined;
  });

  async function restoreFiles() {
    try {
      await buffers?.editor.restoreSession();
    } finally {
      fileIsAwaited = false;
      filesCameBack();
    }
  }

  async function loadFileEditor(editor: Editor): Promise<FileEditor | undefined> {
    try {
      const { installFileEditor } = await import("./file-editor");
      const machines = { connection, targets: () => shell.targets };
      return (fileEditor = await installFileEditor(editor, { machines, filesAreBack }));
    } catch {
      editor.message(editorDidNotLoad);
      fileIsAwaited = false;
      return undefined;
    }
  }

  async function openInEditor(path: string, isStillWanted: () => boolean): Promise<boolean> {
    const files = await fileEditorLoaded;
    return files !== undefined && isStillWanted() && files.open(path, isStillWanted);
  }

  async function openFilesAt(path: string): Promise<OpenFile[]> {
    const files = await fileEditorLoaded;
    return files === undefined ? [] : files.openFilesAt(path);
  }

  async function whileChangingOnDisk(
    paths: readonly string[],
    change: () => Promise<WhereNow>,
  ): Promise<void> {
    const files = await fileEditorLoaded;
    if (files === undefined) await change();
    else await files.whileChangingOnDisk(paths, change);
  }

  function writeClipboard(text: string) {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
  }

  function chooseTextSize(size: TextSize) {
    textSize = size;
    rememberTextSize(size);
  }

  function chooseSlideList(list: SlideList) {
    slideList = list;
    rememberSlideList(list);
  }

  async function chooseNotifications(choice: NotificationChoice): Promise<string | undefined> {
    await (choice === "on" ? notifications.turnOn() : notifications.turnOff());
    return notifications.failure;
  }

  async function logOutHere() {
    if (!(await shell.logOut(logOut))) return;
    saved.drop();
    void notifications.forget();
    loginEnded();
  }

  function loginEnded() {
    forgetFolders();
    onLoggedOut();
  }
</script>

<div class="shell" bind:this={root} style:--terminal-font-size={asRem(textSize)}>
  {#if buffers}
    <AppScreen
      bind:this={screen}
      {buffers}
      {awaited}
      views={{ ...lists.views, ...files.views, ...fileEditor?.views }}
      {openInEditor}
      {filesInEditor}
      onManage={(wanted) => files.manage(wanted)}
      {shell}
      {connection}
      {update}
      {buildId}
      {look}
      {textSize}
      {slideList}
      {notifications}
    />
  {/if}
</div>

<style>
  .shell {
    position: fixed;
    inset-inline: 0;
    inset-block-start: var(--viewport-top, 0px);
    block-size: var(--viewport-height, 100dvh);
    overflow: hidden;
    background: var(--color-bg);
  }
</style>

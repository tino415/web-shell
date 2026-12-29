<script lang="ts">
  import { onMount } from "svelte";
  import type { AppUpdate } from "../app/app-update.svelte";
  import { fetchAuthState, logOut } from "../auth/auth-api";
  import { openBrowserSocket, websocketUrl } from "../connection/browser-socket";
  import { Connection } from "../connection/connection";
  import { forgetFolders } from "../files/recent-folders";
  import { startEditor, type Editor } from "../kernel";
  import { listsFeature } from "../lists";
  import { offscreenRenderer } from "../output/output-renderer";
  import { recallSlideList, rememberSlideList, type SlideList } from "../picker/slide-list";
  import { readTerminalLook, type TerminalLook } from "../terminal/terminal-look";
  import { asRem, recallTextSize, rememberTextSize, type TextSize } from "../terminal/text-size";
  import AppScreen from "./AppScreen.svelte";
  import type { FileEditor } from "./file-editor";
  import { pageTitle } from "./page-title";
  import { keepBuffersWhenPageLeaves, SavedBuffers } from "./saved-buffers";
  import type { SessionBuffers } from "./session-buffers";
  import { browserSessionMemory } from "./session-memory";
  import { shellFeature } from "./shell-feature";
  import { ShellState } from "./shell-state.svelte";
  import { followVisualViewport } from "./visual-viewport";

  interface Props {
    buildId: string;
    update: AppUpdate;
    onLoggedOut(): void;
  }

  let { buildId, update, onLoggedOut }: Props = $props();

  const connection = new Connection({
    url: websocketUrl(location),
    openSocket: openBrowserSocket,
    isLoggedIn: async () => (await fetchAuthState()).loggedIn,
  });
  const shell = new ShellState({
    connection,
    renderer: offscreenRenderer(),
    memory: browserSessionMemory,
  });
  const saved = new SavedBuffers();
  const lists = listsFeature();
  const sessions = shellFeature({
    shell,
    onTextSize: chooseTextSize,
    onSlideList: chooseSlideList,
    onLogOut: logOutHere,
    unsavedInBrowser: () => saved.unsaved(),
    onInstalled: (installed) => (buffers = installed),
  });

  let root: HTMLDivElement;
  let buffers = $state.raw<SessionBuffers | undefined>(undefined);
  let fileEditor = $state.raw<FileEditor | undefined>(undefined);
  let fileEditorLoaded: Promise<FileEditor | undefined>;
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
    fileEditorLoaded = startEditor({ session: saved, writeClipboard }, [lists, sessions]).then(
      loadFileEditor,
    );
    const keepBuffers = () => buffers?.editor.keepSession();
    const stopKeeping = keepBuffersWhenPageLeaves({ keepSession: keepBuffers });
    const stopFollowingLogOut = saved.followLogOutInAnotherTab();
    const stayOnWhatIsShown = () => saved.stayOnWhatIsShown();
    window.addEventListener("keydown", stayOnWhatIsShown, true);
    window.addEventListener("pointerdown", stayOnWhatIsShown, true);
    return () => {
      keepBuffers();
      stopKeeping();
      stopFollowingLogOut();
      window.removeEventListener("keydown", stayOnWhatIsShown, true);
      window.removeEventListener("pointerdown", stayOnWhatIsShown, true);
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
    document.title = pageTitle(shell.session?.cwd, shell.target?.facts?.home);
  });

  let restored = false;
  $effect(() => {
    if (restored || !fileEditor || !shell.isConnected || shell.targets.length === 0) return;
    restored = true;
    void buffers?.editor.restoreSession();
  });

  async function loadFileEditor(editor: Editor): Promise<FileEditor | undefined> {
    try {
      const { installFileEditor } = await import("./file-editor");
      const machines = { connection, targets: () => shell.targets };
      return (fileEditor = await installFileEditor(editor, machines));
    } catch {
      editor.message("The editor did not load, so files open to read only. Reload to try again.");
      return undefined;
    }
  }

  async function openInEditor(path: string, isStillWanted: () => boolean): Promise<boolean> {
    const files = await fileEditorLoaded;
    return files !== undefined && isStillWanted() && files.open(path, isStillWanted);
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

  async function logOutHere() {
    if (!(await shell.logOut(logOut))) return;
    saved.drop();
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
      {buffers}
      views={{ ...lists.views, ...fileEditor?.views }}
      {openInEditor}
      {shell}
      {connection}
      {update}
      {buildId}
      {look}
      {textSize}
      {slideList}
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

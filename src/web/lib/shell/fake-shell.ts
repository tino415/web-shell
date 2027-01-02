import type { TargetSummary } from "../../../shared/machine";
import type { ClientMessage, ServerMessage, SessionSummary } from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import { filesFeature } from "../files";
import type { FilesInEditor } from "../files/entry-change.svelte";
import { startEditor, type Editor, type SessionStore } from "../kernel";
import { listsFeature } from "../lists";
import type { ListContent } from "../lists/list-content.svelte";
import { plainOutput } from "../output/rendered-output";
import type { SessionBuffers } from "./session-buffers";
import { shellFeature, type ShellFeatureOptions } from "./shell-feature";
import { ShellState, type SessionMemory } from "./shell-state.svelte";

export const box: TargetSummary = { id: "local", kind: "local", label: "box", status: "connected" };
export const far: TargetSummary = { id: "ssh:far", kind: "ssh", label: "far", status: "connected" };

export function sessionOn(
  target: TargetSummary,
  id: string,
  { cwd = "/home/me", createdAt = Number(id.replace(/\D/g, "")) } = {},
): SessionSummary {
  return { id, targetId: target.id, cwd, createdAt };
}

type Listeners = Partial<Omit<ShellFeatureOptions, "shell" | "connection" | "onInstalled">>;

interface Surroundings {
  targets?: TargetSummary[];
  session?: SessionStore;
  remembered?: string | "none";
  tapped?: string;
}

const noFilesInEditor: FilesInEditor = {
  openAt: async () => [],
  whileChanging: async (_targetId, _paths, change) => void (await change()),
};

class FakeMemory implements SessionMemory {
  readonly written: (string | undefined)[] = [];
  constructor(private sessionId: string | undefined) {}
  recall() {
    return this.sessionId;
  }
  remember(sessionId: string | undefined) {
    this.sessionId = sessionId;
    this.written.push(sessionId);
  }
}

export class FakeShell {
  private constructor(
    readonly shell: ShellState,
    readonly editor: Editor,
    readonly buffers: SessionBuffers,
    readonly connection: Connection,
    readonly memory: FakeMemory,
    private readonly sockets: FakeSockets,
  ) {}

  static async with(
    sessions: SessionSummary[],
    {
      targets = [box, far],
      session,
      remembered = sessions[0]?.id,
      tapped,
      ...listeners
    }: Listeners & Surroundings = {},
  ): Promise<FakeShell> {
    const memory = new FakeMemory(remembered === "none" ? undefined : remembered);
    const sockets = new FakeSockets();
    const connection = new Connection({
      url: "ws://shell/ws",
      openSocket: sockets.openSocket,
      isLoggedIn: async () => true,
    });
    const shell = new ShellState({
      connection,
      memory,
      tappedSessionId: tapped,
      renderer: { render: async (data, size) => plainOutput(data, size.cols) },
    });
    connection.start();
    const socket = sockets.latest();
    socket.open();
    socket.receive({ type: "ready", user: "me", targets, sessions });
    let buffers: SessionBuffers | undefined;
    const files = filesFeature({
      shell,
      filesInEditor: noFilesInEditor,
      openInEditor: async () => false,
      showBlock: () => undefined,
      onChanged: () => undefined,
    });
    const editor = await startEditor({ session }, [
      listsFeature(),
      files,
      shellFeature({
        shell,
        connection,
        onTextSize: () => undefined,
        onSlideList: () => undefined,
        onNotifications: async () => undefined,
        onOpenFolder: () => undefined,
        onManageFiles: (wanted) => files.manage(wanted),
        onOpenSettings: () => undefined,
        onRunLine: () => undefined,
        onShowOutput: async () => undefined,
        onInsertLine: () => undefined,
        fileEditorLoaded: async () => true,
        onLogOut: async () => undefined,
        unsavedInBrowser: () => [],
        ...listeners,
        onInstalled: (installed) => (buffers = installed),
      }),
    ]);
    buffers!.keepInStep();
    return new FakeShell(shell, editor, buffers!, connection, memory, sockets);
  }

  private get socket(): FakeSocket {
    return this.sockets.latest();
  }

  get bufferNames(): string[] {
    return this.editor.buffers
      .map((buffer) => buffer.name)
      .filter((name) => name.includes("shell*"));
  }

  get shown(): string | undefined {
    return this.editor.current?.name;
  }

  async rowsOfMessages(): Promise<[string, string | undefined, string | undefined][]> {
    await this.editor.runCommand("show-messages");
    const { rows } = this.editor.current!.content as ListContent;
    return rows.map(({ title, detail, keys }) => [title, detail, keys]);
  }

  async receive(message: ServerMessage): Promise<void> {
    this.socket.receive(message);
    await this.settle();
  }

  asked<Type extends ClientMessage["type"]>(type: Type): Extract<ClientMessage, { type: Type }> {
    const found = this.socket.sent.findLast((message) => message.type === type);
    if (!found) throw new Error(`the server was not asked to ${type}`);
    return found as Extract<ClientMessage, { type: Type }>;
  }

  async refuse(type: ClientMessage["type"], message: string): Promise<void> {
    const request = this.asked(type) as { requestId: string };
    await this.receive({ type: "failed", requestId: request.requestId, message });
  }

  async settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    this.buffers.keepInStep();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  loseTheServer(): void {
    this.socket.closeFromServer();
  }

  async reachTheServerAgain(): Promise<void> {
    this.connection.reconnectNow();
    this.socket.open();
    const { targets, sessions } = this.shell;
    await this.receive({ type: "ready", user: "me", targets, sessions });
  }

  stop(): void {
    this.connection.stop();
  }
}

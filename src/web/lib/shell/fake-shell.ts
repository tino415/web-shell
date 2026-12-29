import type { TargetSummary } from "../../../shared/machine";
import type { ClientMessage, ServerMessage, SessionSummary } from "../../../shared/protocol";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import { startEditor, type Editor, type SessionStore } from "../kernel";
import { listsFeature } from "../lists";
import { plainOutput } from "../output/rendered-output";
import type { SessionBuffers } from "./session-buffers";
import { shellFeature, type ShellFeatureOptions } from "./shell-feature";
import { ShellState } from "./shell-state.svelte";

export const box: TargetSummary = { id: "local", kind: "local", label: "box", status: "connected" };
export const far: TargetSummary = { id: "ssh:far", kind: "ssh", label: "far", status: "connected" };

export function sessionOn(
  target: TargetSummary,
  id: string,
  { cwd = "/home/me", createdAt = Number(id.replace(/\D/g, "")) } = {},
): SessionSummary {
  return { id, targetId: target.id, cwd, createdAt };
}

type Listeners = Partial<Omit<ShellFeatureOptions, "shell" | "onInstalled">>;

interface Surroundings {
  targets?: TargetSummary[];
  session?: SessionStore;
}

export class FakeShell {
  private constructor(
    readonly shell: ShellState,
    readonly editor: Editor,
    readonly buffers: SessionBuffers,
    readonly connection: Connection,
    private readonly socket: FakeSocket,
  ) {}

  static async with(
    sessions: SessionSummary[],
    { targets = [box, far], session, ...listeners }: Listeners & Surroundings = {},
  ): Promise<FakeShell> {
    const sockets = new FakeSockets();
    const connection = new Connection({
      url: "ws://shell/ws",
      openSocket: sockets.openSocket,
      isLoggedIn: async () => true,
    });
    const shell = new ShellState({
      connection,
      memory: { recall: () => sessions[0]?.id, remember: () => undefined },
      renderer: { render: async (data, size) => plainOutput(data, size.cols) },
    });
    connection.start();
    const socket = sockets.latest();
    socket.open();
    socket.receive({ type: "ready", user: "me", targets, sessions });
    let buffers: SessionBuffers | undefined;
    const editor = await startEditor({ session }, [
      listsFeature(),
      shellFeature({
        shell,
        onTextSize: () => undefined,
        onSlideList: () => undefined,
        onLogOut: async () => undefined,
        unsavedInBrowser: () => [],
        ...listeners,
        onInstalled: (installed) => (buffers = installed),
      }),
    ]);
    buffers!.keepInStep();
    return new FakeShell(shell, editor, buffers!, connection, socket);
  }

  get bufferNames(): string[] {
    return this.editor.buffers
      .map((buffer) => buffer.name)
      .filter((name) => name.includes("shell*"));
  }

  get shown(): string | undefined {
    return this.editor.current?.name;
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

  stop(): void {
    this.connection.stop();
  }
}

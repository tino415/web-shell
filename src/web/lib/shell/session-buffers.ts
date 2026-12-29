import type { SessionId, SessionSummary } from "../../../shared/protocol";
import type { Buffer, Editor } from "../kernel";
import { pathOnTarget } from "../machine/machine-path";
import { oldestFirst, sessionNames } from "./session-names";
import { pressOnThePage } from "./key-on-the-page";
import type { ShellState } from "./shell-state.svelte";

export const shellKind = "shell";

export function isSessionBuffer(buffer: Buffer | undefined): boolean {
  return buffer?.kind === shellKind;
}

export class SessionBuffers {
  readonly #buffers = new Map<SessionId, Buffer>();
  readonly #closing = new Set<SessionId>();
  #sessionBefore: SessionId | undefined;
  #shownBefore: Buffer | undefined;
  #sessionLeftTheScreen = false;

  constructor(
    readonly editor: Editor,
    private readonly shell: ShellState,
  ) {
    editor.registerBufferKind({
      kind: shellKind,
      saved: () => undefined,
      killed: (buffer) => void this.#closeSessionOf(buffer),
      receiveKey: (_, stroke) => {
        if (!pressOnThePage(stroke)) editor.message(`${stroke} is undefined`);
        return true;
      },
    });
  }

  bufferOf(sessionId: SessionId | undefined): Buffer | undefined {
    return sessionId === undefined ? undefined : this.#buffers.get(sessionId);
  }

  showSession(): void {
    const buffer = this.bufferOf(this.shell.sessionId);
    if (buffer && buffer !== this.editor.current) this.editor.show(buffer);
  }

  keepInStep(): void {
    this.#dropClosedSessions();
    this.#addNewSessions();
    if (!this.editor.busy) this.#nameSessions();
    this.#agreeOnTheSession();
    this.#sessionBefore = this.shell.sessionId;
    this.#shownBefore = this.editor.current;
  }

  #dropClosedSessions(): void {
    const open = new Set(this.shell.sessions.map((session) => session.id));
    const closed = [...this.#buffers].filter(([sessionId]) => !open.has(sessionId));
    for (const [sessionId, buffer] of closed) {
      this.#sessionLeftTheScreen ||= buffer === this.editor.current;
      this.#buffers.delete(sessionId);
      this.editor.kill(buffer);
    }
  }

  #addNewSessions(): void {
    const names = sessionNames(this.shell);
    for (const session of oldestFirst(this.shell.sessions).reverse()) {
      if (this.#buffers.has(session.id) || this.#closing.has(session.id)) continue;
      const buffer = this.editor.createBuffer({
        kind: shellKind,
        name: names.get(session.id)!,
        mode: "shell-mode",
        content: session.id,
        directory: directoryOf(session, this.shell),
      });
      this.#buffers.set(session.id, buffer);
    }
  }

  #nameSessions(): void {
    const names = sessionNames(this.shell);
    for (const session of this.shell.sessions) {
      const buffer = this.#buffers.get(session.id);
      if (!buffer) continue;
      buffer.name = names.get(session.id)!;
      buffer.directory = directoryOf(session, this.shell);
    }
  }

  #agreeOnTheSession(): void {
    const { current } = this.editor;
    const { sessionId } = this.shell;
    const switched = current !== this.#shownBefore;
    const switchedByChoice = switched && this.#isOpen(this.#shownBefore);
    const openedAnother = sessionId !== this.#sessionBefore && isSessionBuffer(current);
    if (switchedByChoice) this.#sessionLeftTheScreen = false;
    if (current === undefined || openedAnother) this.showSession();
    else if (switched && isSessionBuffer(current)) this.#openSessionOf(current);
    else if (this.#sessionLeftTheScreen) this.showSession();
    if (isSessionBuffer(this.editor.current)) this.#sessionLeftTheScreen = false;
  }

  #isOpen(buffer: Buffer | undefined): boolean {
    return buffer !== undefined && this.editor.buffers.includes(buffer);
  }

  #openSessionOf(buffer: Buffer): void {
    if (this.bufferOf(sessionIdOf(buffer)) === buffer) {
      void this.shell.openSession(sessionIdOf(buffer));
      return;
    }
    this.editor.kill(buffer);
    this.showSession();
    this.editor.message(`The session of ${buffer.name} is closed`);
  }

  async #closeSessionOf(buffer: Buffer): Promise<void> {
    const sessionId = sessionIdOf(buffer);
    if (this.bufferOf(sessionId) !== buffer) return;
    this.#sessionLeftTheScreen ||= buffer === this.#shownBefore;
    this.#buffers.delete(sessionId);
    this.#closing.add(sessionId);
    await this.shell.closeSession(sessionId);
    this.#closing.delete(sessionId);
    this.keepInStep();
  }
}

function sessionIdOf(buffer: Buffer): SessionId {
  return buffer.content as SessionId;
}

function directoryOf(session: SessionSummary, shell: ShellState): string {
  const target = shell.targetOf(session);
  return (target && pathOnTarget(target, session.cwd)) ?? "/";
}

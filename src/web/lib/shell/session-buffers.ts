import type { SessionId, SessionSummary } from "../../../shared/protocol";
import type { Buffer, Editor } from "../kernel";
import { pathOnTarget } from "../machine/machine-path";
import { oldestFirst, sessionNames } from "./session-names";
import { pressOnThePage } from "./key-on-the-page";
import type { ShellState } from "./shell-state.svelte";

export const shellKind = "shell";

export function isSessionBuffer(
  buffer: Buffer | undefined,
): buffer is Buffer & { kind: typeof shellKind } {
  return buffer?.kind === shellKind;
}

interface OpenSession {
  buffer: Buffer;
  targetId: string;
}

export class SessionBuffers {
  readonly #open = new Map<SessionId, OpenSession>();
  readonly #closing = new Set<SessionId>();
  #sessionBefore: SessionId | undefined;
  #shownBefore: Buffer | undefined;

  constructor(
    readonly editor: Editor,
    private readonly shell: ShellState,
  ) {
    editor.registerBufferKind({
      kind: shellKind,
      saved: () => undefined,
      state: (buffer) => (this.shell.programRunsIn(sessionIdOf(buffer)) ? "running" : undefined),
      doubtAboutKilling: (buffer) => doubtAboutClosing(buffer, this.shell),
      killed: (buffer) => void this.#closeSessionOf(buffer),
      receiveKey: (_, stroke) => {
        if (!pressOnThePage(stroke)) editor.message(`${stroke} is undefined`);
        return true;
      },
    });
  }

  bufferOf(sessionId: SessionId | undefined): Buffer | undefined {
    return sessionId === undefined ? undefined : this.#open.get(sessionId)?.buffer;
  }

  showSession(): void {
    const buffer = this.bufferOf(this.shell.sessionId);
    if (buffer && buffer !== this.editor.current) this.editor.show(buffer);
  }

  keepInStep(): void {
    if (this.editor.current !== this.#shownBefore) this.#rememberWhatIsShown();
    this.#dropEndedSessions();
    this.#addNewSessions();
    if (!this.editor.busy) this.#nameSessions();
    this.#agreeOnTheSession();
    this.#sessionBefore = this.shell.sessionId;
    this.#shownBefore = this.editor.current;
    if (this.#shownBefore) this.shell.awaitedSessionId = undefined;
  }

  #rememberWhatIsShown(): void {
    const { current } = this.editor;
    this.shell.memory.remember(isSessionBuffer(current) ? sessionIdOf(current) : undefined);
  }

  #dropEndedSessions(): void {
    const listed = new Set(this.shell.sessions.map((session) => session.id));
    const ended = [...this.#open].filter(([sessionId]) => !listed.has(sessionId));
    for (const [sessionId, { buffer, targetId }] of ended) {
      this.#open.delete(sessionId);
      this.editor.kill(buffer);
      this.editor.message(`The shell on ${labelOf(targetId, this.shell)} has ended.`);
    }
  }

  #addNewSessions(): void {
    const names = sessionNames(this.shell);
    for (const session of oldestFirst(this.shell.sessions).reverse()) {
      if (this.#open.has(session.id) || this.#closing.has(session.id)) continue;
      const buffer = this.editor.createBuffer({
        kind: shellKind,
        name: names.get(session.id)!,
        mode: "shell-mode",
        content: session.id,
        directory: directoryOf(session, this.shell),
      });
      this.#open.set(session.id, { buffer, targetId: session.targetId });
    }
  }

  #nameSessions(): void {
    const names = sessionNames(this.shell);
    for (const session of this.shell.sessions) {
      const buffer = this.bufferOf(session.id);
      if (!buffer) continue;
      buffer.name = names.get(session.id)!;
      buffer.directory = directoryOf(session, this.shell);
    }
  }

  #agreeOnTheSession(): void {
    const { current } = this.editor;
    const { sessionId } = this.shell;
    const openedAnother = sessionId !== undefined && sessionId !== this.#sessionBefore;
    if (openedAnother && (current === undefined || isSessionBuffer(current))) {
      this.showSession();
      if (sessionId !== this.shell.memory.recall()) this.#rememberWhatIsShown();
    } else if (current !== this.#shownBefore && isSessionBuffer(current)) {
      this.#openSessionOf(current);
    }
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
    this.#open.delete(sessionId);
    this.#closing.add(sessionId);
    await this.shell.closeSession(sessionId);
    this.#closing.delete(sessionId);
    this.keepInStep();
  }
}

function doubtAboutClosing(buffer: Buffer, shell: ShellState): string | undefined {
  const programRuns = shell.programRunsIn(sessionIdOf(buffer));
  if (programRuns === undefined) return `${buffer.name} is still loading; close it anyway? `;
  return programRuns ? `A program is running in ${buffer.name}; close it anyway? ` : undefined;
}

function sessionIdOf(buffer: Buffer): SessionId {
  return buffer.content as SessionId;
}

function labelOf(targetId: string, { targets }: ShellState): string {
  return targets.find(({ id }) => id === targetId)?.label ?? targetId;
}

function directoryOf(session: SessionSummary, shell: ShellState): string {
  const target = shell.targetOf(session);
  return (target && pathOnTarget(target, session.cwd)) ?? "/";
}

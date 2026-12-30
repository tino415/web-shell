import { createHash, randomBytes } from "node:crypto";
import type { DirectoryReading, FileReading, FolderMeasuring } from "../../shared/files";
import { fileReadLimit } from "../../shared/file-read-limit";
import type { MachineFacts, TargetKind, TargetStatus, TargetSummary } from "../../shared/machine";
import type { BlockSignal, SessionId, TerminalSize } from "../../shared/protocol";
import {
  textReadLimit,
  textWriteLimit,
  type DirectoryMaking,
  type ExpectedOnDisk,
  type FileStat,
  type TextReading,
  type TextWriting,
} from "../../shared/text-files";
import {
  AgentClient,
  AgentFailure,
  type AgentChange,
  type AgentClientOptions,
  type AgentProcess,
} from "../agent/agentClient";
import { agentShellArguments } from "../agent/agentScript";
import { UnencodableRequestError, splitFields, takeFields } from "../agent/wire";
import {
  blockNotRunningMessage,
  deliverOnceLauncherIsUp,
  type BlockSignalRoute,
  type SignalOutcome,
} from "./blockSignals";
import { completionWords } from "./completionWords";
import { parseDirectoryReading, parseFolderMeasuring } from "./directory-reading";
import { parseFileReading } from "./file-reading";
import { PendingBlock } from "./pendingBlock";
import type {
  BashCompletionAnswer,
  BlockProcess,
  CaptureOptions,
  CapturedRun,
  DirectoryEntry,
  Target,
} from "./target";
import {
  agentTimeOf,
  parseDirectoryMaking,
  parseFileStat,
  parseTextReading,
  parseTextWriting,
} from "./text-file-answers";

export interface TargetTransport {
  startAgent(): AgentProcess | Promise<AgentProcess>;
  spawnUnderTerminal(argv: string[], size: TerminalSize, signals: BlockSignalRoute): BlockProcess;
  close?(): Promise<void>;
}

export interface TargetIdentity {
  id: string;
  kind: TargetKind;
  label: string;
}

const factsTimeoutMs = 30_000;
const openSessionTimeoutMs = 20_000;
const completionTimeoutMs = 8_000;
const captureMarginMs = 5_000;
const signalCommandDeadlineMs = 5_000;
const browseLimit = 5000;
const browseTimeoutMs = 5_000;
const measureLimit = 100_000;
const measureTimeoutMs = 5_000;
const readTimeoutMs = 5_000;
const textFileTimeoutMs = 20_000;

const answerWithoutSpec: BashCompletionAnswer = {
  words: [],
  completionFunction: null,
  filenames: false,
  nospace: false,
  fallBackToFiles: true,
};

const emptyAnswer: BashCompletionAnswer = {
  words: [],
  completionFunction: null,
  filenames: false,
  nospace: false,
  fallBackToFiles: false,
};

export class AgentTarget implements Target {
  readonly #identity: TargetIdentity;
  readonly #transport: TargetTransport;
  readonly #client: AgentClient;
  readonly #sessionGenerations = new Map<SessionId, number>();
  readonly #blocks = new Set<BlockProcess>();
  #status: TargetStatus = "disconnected";
  #failure: string | undefined;
  #facts: MachineFacts | undefined;
  #connecting: Promise<MachineFacts> | null = null;
  readonly #statusListeners = new Set<(summary: TargetSummary) => void>();

  constructor(
    identity: TargetIdentity,
    transport: TargetTransport,
    options: AgentClientOptions = {},
  ) {
    this.#identity = identity;
    this.#transport = transport;
    this.#client = new AgentClient(() => transport.startAgent(), {
      ...options,
      sessionsInUse: () => [...this.#sessionGenerations.keys()].map(sessionKey),
    });
    this.#client.onChange((change) => this.#agentChanged(change));
  }

  get agent(): AgentClient {
    return this.#client;
  }

  summary(): TargetSummary {
    return {
      ...this.#identity,
      status: this.#status,
      ...(this.#failure === undefined ? {} : { failure: this.#failure }),
      ...(this.#facts === undefined ? {} : { facts: this.#facts }),
    };
  }

  onStatusChange(listener: (summary: TargetSummary) => void): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  connect(): Promise<MachineFacts> {
    if (this.#status === "connected" && this.#facts) return Promise.resolve(this.#facts);
    this.#connecting ??= this.#exploreMachine().finally(() => (this.#connecting = null));
    return this.#connecting;
  }

  async disconnect(): Promise<void> {
    for (const block of this.#blocks) block.signal("HUP");
    this.#blocks.clear();
    await this.#client.stop();
    await this.#transport.close?.();
    this.#changeStatus("disconnected");
  }

  async openSession(sessionId: SessionId): Promise<{ cwd: string }> {
    await this.#client.start();
    const generation = this.#client.generation;
    const cwd = await this.#client.request(
      "open-session",
      [sessionKey(sessionId)],
      openSessionTimeoutMs,
    );
    this.#sessionGenerations.set(sessionId, generation);
    return { cwd: cwd.toString("utf8") };
  }

  async closeSession(sessionId: SessionId): Promise<void> {
    this.#sessionGenerations.delete(sessionId);
    await this.#client.request("close-session", [sessionKey(sessionId)]);
  }

  async sessionCwd(sessionId: SessionId): Promise<string> {
    const payload = await this.#client.request("session-cwd", [await this.#liveSession(sessionId)]);
    return payload.toString("utf8");
  }

  spawnBlock(sessionId: SessionId, line: string, size: TerminalSize): BlockProcess {
    const startLauncher = (startSize: TerminalSize) =>
      this.#startLauncher(sessionId, line, startSize);
    const block = this.#isSessionLive(sessionId)
      ? startLauncher(size)
      : new PendingBlock(this.#liveSession(sessionId), startLauncher, size);
    this.#blocks.add(block);
    block.onExit(() => this.#blocks.delete(block));
    return block;
  }

  async bashComplete(
    sessionId: SessionId,
    line: string,
    cursor: number,
  ): Promise<BashCompletionAnswer> {
    const words = completionWords(line, cursor);
    if (words.inCommandPosition) return answerWithoutSpec;
    const fields = [
      await this.#liveSession(sessionId),
      words.before,
      words.after,
      String(words.cword),
      words.commandName,
      words.currentWord,
      words.previousWord,
      words.wordToMatch,
      ...words.words,
    ];
    let payload: Buffer;
    try {
      payload = await this.#client.request("complete", fields, completionTimeoutMs);
    } catch (error) {
      if (error instanceof UnencodableRequestError) return emptyAnswer;
      throw error;
    }
    const [completionFunction = "", filenames, nospace, fallBackToFiles, ...replies] =
      splitFields(payload);
    return {
      words: unique(
        replies.filter((reply) => reply !== "").map((reply) => words.replacedPrefix + reply),
      ),
      completionFunction: completionFunction || null,
      filenames: filenames === "1",
      nospace: nospace === "1",
      fallBackToFiles: fallBackToFiles === "1",
    };
  }

  async listDirectory(sessionId: SessionId, path: string): Promise<DirectoryEntry[]> {
    const fields = splitFields(
      await this.#client.request("list-directory", [await this.#liveSession(sessionId), path]),
    );
    const entries: DirectoryEntry[] = [];
    for (let index = 0; index + 1 < fields.length; index += 2) {
      entries.push({ name: fields[index + 1] as string, isDirectory: fields[index] === "d" });
    }
    return entries;
  }

  async browseDirectory(path: string): Promise<DirectoryReading> {
    return parseDirectoryReading(
      await this.#client.request("browse-directory", [path, String(browseLimit)], browseTimeoutMs),
    );
  }

  async measureFolder(path: string): Promise<FolderMeasuring> {
    return parseFolderMeasuring(
      await this.#client.request("measure-folder", [path, String(measureLimit)], measureTimeoutMs),
    );
  }

  async readFile(path: string): Promise<FileReading> {
    return parseFileReading(
      await this.#client.request("read-file", [path, String(fileReadLimit + 1)], readTimeoutMs),
      fileReadLimit,
    );
  }

  async statFile(path: string): Promise<FileStat> {
    return parseFileStat(await this.#client.request("stat-file", [path], textFileTimeoutMs));
  }

  async readTextFile(path: string): Promise<TextReading> {
    const fields = [path, String(textReadLimit + 1)];
    return parseTextReading(
      await this.#client.request("read-text-file", fields, textFileTimeoutMs),
      textReadLimit,
    );
  }

  async writeTextFile(path: string, text: string, expected?: ExpectedOnDisk): Promise<TextWriting> {
    if (Buffer.byteLength(text) > textWriteLimit) return { done: false, failure: "tooLarge" };
    if (text.includes("\0") || !text.isWellFormed()) return { done: false, failure: "notText" };
    const fields = [path, expectedByAgent(expected), { asFile: text }];
    return parseTextWriting(await this.#client.request("write-file", fields, textFileTimeoutMs));
  }

  async makeDirectory(path: string): Promise<DirectoryMaking> {
    return parseDirectoryMaking(
      await this.#client.request("make-directory", [path], textFileTimeoutMs),
    );
  }

  async capture(options: CaptureOptions): Promise<CapturedRun> {
    const session =
      options.sessionId === undefined ? "" : await this.#liveSession(options.sessionId);
    const payload = await this.#client.request(
      "capture",
      [
        session,
        options.cwd ?? "",
        String(Math.max(1, Math.round(options.timeoutMs))),
        String(Math.max(0, Math.floor(options.maxBytes))),
        ...options.argv,
      ],
      options.timeoutMs + captureMarginMs,
    );
    const { fields, rest } = takeFields(payload, 2);
    return {
      exitCode: Number(fields[0]),
      stdout: rest.toString("utf8"),
      timedOut: fields[1] === "1",
    };
  }

  async #exploreMachine(): Promise<MachineFacts> {
    this.#changeStatus("connecting");
    try {
      this.#facts = parseFacts(await this.#client.request("facts", [], factsTimeoutMs));
      this.#changeStatus("connected");
      return this.#facts;
    } catch (error) {
      this.#changeStatus("failed", error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  #agentChanged(change: AgentChange): void {
    switch (change.kind) {
      case "starting":
        return this.#changeStatus("connecting");
      case "ready":
        if (this.#facts && !this.#connecting) this.#changeStatus("connected");
        return;
      case "ended":
        return this.#changeStatus("disconnected");
      case "failedToStart":
        return this.#changeStatus("failed", change.reason);
    }
  }

  #changeStatus(status: TargetStatus, failure?: string): void {
    if (status === this.#status && failure === this.#failure) return;
    this.#status = status;
    this.#failure = failure;
    const summary = this.summary();
    for (const listener of this.#statusListeners) listener(summary);
  }

  #isSessionLive(sessionId: SessionId): boolean {
    return (
      this.#client.hello !== null &&
      this.#sessionGenerations.get(sessionId) === this.#client.generation
    );
  }

  #startLauncher(sessionId: SessionId, line: string, size: TerminalSize): BlockProcess {
    const hello = this.#client.hello;
    if (!hello) throw new Error(`${this.#identity.label} is not connected`);
    const blockKey = randomBytes(16).toString("hex");
    return this.#transport.spawnUnderTerminal(
      [
        hello.bashPath,
        ...agentShellArguments,
        `${hello.runtimeDirectory}/launcher.bash`,
        `${hello.sessionsDirectory}/${sessionKey(sessionId)}`,
        line,
        `${hello.sessionsDirectory}/blocks/${blockKey}`,
      ],
      size,
      {
        throughAgent: (signal) =>
          deliverOnceLauncherIsUp(() => this.#signalThroughAgent(blockKey, signal)),
        commandOnMachine: (signal) => [
          hello.bashPath,
          ...agentShellArguments,
          `${hello.runtimeDirectory}/worker.bash`,
          hello.runtimeDirectory,
          String(signalCommandDeadlineMs),
          "signal-block",
          blockKey,
          signal,
        ],
      },
    );
  }

  async #signalThroughAgent(blockKey: string, signal: BlockSignal): Promise<SignalOutcome> {
    if (this.#client.hello === null) return "failed";
    try {
      await this.#client.request("signal-block", [blockKey, signal]);
      return "delivered";
    } catch (error) {
      const notRunning =
        error instanceof AgentFailure && error.message.includes(blockNotRunningMessage);
      return notRunning ? "notRunning" : "failed";
    }
  }

  async #liveSession(sessionId: SessionId): Promise<string> {
    const key = sessionKey(sessionId);
    const openedIn = this.#sessionGenerations.get(sessionId);
    if (openedIn === undefined) return key;
    await this.#client.start();
    if (openedIn !== this.#client.generation) await this.#resumeAfterAgentRestart(sessionId);
    return key;
  }

  async #resumeAfterAgentRestart(sessionId: SessionId): Promise<void> {
    const generation = this.#client.generation;
    const outcome = await this.#client.request(
      "resume-session",
      [sessionKey(sessionId)],
      openSessionTimeoutMs,
    );
    this.#sessionGenerations.set(sessionId, generation);
    if (outcome.toString("utf8") !== "kept") {
      console.warn(
        `web-shell: the agent on ${this.#identity.label} restarted; session state was reset`,
      );
    }
  }
}

function sessionKey(sessionId: SessionId): string {
  return createHash("sha256").update(sessionId, "utf8").digest("hex");
}

function expectedByAgent(expected: ExpectedOnDisk | undefined): string {
  if (expected === undefined) return "anything";
  return expected === "absent" ? "absent" : agentTimeOf(expected);
}

function parseFacts(payload: Buffer): MachineFacts {
  const [
    hostname = "",
    user = "",
    home = "",
    osName = "",
    kernel = "",
    arch = "",
    bashVersion = "",
    bashCompletionLibrary = "",
    carapace = "",
    fish = "",
    ...commandNames
  ] = splitFields(payload);
  return {
    hostname,
    user,
    home,
    osName,
    kernel,
    arch,
    bashVersion,
    commandNames: commandNames.filter((name) => name !== ""),
    completionSources: {
      bashCompletion: bashCompletionLibrary !== "",
      carapace: carapace === "1",
      fish: fish === "1",
    },
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

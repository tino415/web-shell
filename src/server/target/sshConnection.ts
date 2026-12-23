import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { BlockSignal, TerminalSize } from "../../shared/protocol";
import type { AgentProcess } from "../agent/agentClient";
import { readAgentScript } from "../agent/agentScript";
import { agentProcessFrom } from "../agent/childProcessAgent";
import {
  blockNotRunningExitCode,
  deliverOnceLauncherIsUp,
  isClosingSignal,
  type BlockSignalRoute,
  type SignalOutcome,
} from "./blockSignals";
import type { ControlSockets } from "./controlSockets";
import { commandThroughShForEveryLoginShell, shellCommand } from "./shellQuote";
import { agentBootstrapCommand } from "./sshBootstrap";
import { describeSshFailure, type SshFailureContext } from "./sshFailure";
import type { BlockExit, BlockProcess } from "./target";
import { TerminalBlock, openTerminal, type EndedBlock } from "./terminalBlock";

export interface SshConnectionOptions {
  alias: string;
  configFile?: string;
  controlSockets: ControlSockets;
  env?: NodeJS.ProcessEnv;
  signalExitWindowMs?: number;
}

export class SshFailure extends Error {}

const sshFailedExitCode = 255;
const controlPersistSeconds = 60;
const masterExitWaitMs = 3_000;
const signalCommandTimeoutMs = 5_000;

const sharedOptions = [
  "BatchMode=yes",
  "ConnectTimeout=10",
  "ServerAliveInterval=15",
  "ServerAliveCountMax=3",
];

export class SshConnection {
  readonly #alias: string;
  readonly #configFile: string | undefined;
  readonly #controlSockets: ControlSockets;
  readonly #env: NodeJS.ProcessEnv;
  readonly #signalExitWindowMs: number;
  #masterStarting: Promise<void> | null = null;
  #masterTried = false;

  constructor(options: SshConnectionOptions) {
    this.#alias = options.alias;
    this.#configFile = options.configFile;
    this.#controlSockets = options.controlSockets;
    this.#env = options.env ?? process.env;
    this.#signalExitWindowMs = options.signalExitWindowMs ?? 5_000;
  }

  async startAgent(): Promise<AgentProcess> {
    await this.#ensureMaster();
    const script = readAgentScript();
    const child = spawn("ssh", this.#arguments(["-T"], agentBootstrapCommand(script)), {
      stdio: "pipe",
      detached: true,
      env: this.#env,
    });
    child.stdin.on("error", () => undefined);
    child.stdin.write(script);
    return this.#agentProcess(child);
  }

  spawnBlock(argv: string[], size: TerminalSize, signals: BlockSignalRoute): BlockProcess {
    const terminal = openTerminal(
      ["ssh", ...this.#arguments(["-tt", "-q"], commandThroughShForEveryLoginShell(argv))],
      size,
      this.#env,
    );
    const signalsSent: SentSignal[] = [];
    return new TerminalBlock(terminal, {
      deliverSignal: (signal) => {
        signalsSent.push({ signal, at: Date.now() });
        void this.#signalBlock(signals, signal).then((outcome) => {
          if (outcome !== "delivered" && isClosingSignal(signal)) terminal.kill("SIGTERM");
        });
      },
      settleExit: (exit) => this.#settleBlockExit(exit, signalsSent),
    });
  }

  async close(): Promise<void> {
    if (!this.#masterTried || !(await this.isMasterRunning())) return;
    await runSsh(this.#arguments(["-O", "exit"]), this.#env);
    const deadline = Date.now() + masterExitWaitMs;
    while ((await this.isMasterRunning()) && Date.now() < deadline) await delay(50);
  }

  async isMasterRunning(): Promise<boolean> {
    return (await runSsh(this.#arguments(["-O", "check"]), this.#env)).exitCode === 0;
  }

  // Its own channel over the shared connection keeps a signal from waiting behind the requests
  // queued for the agent; the agent is the way left when that channel cannot run.
  async #signalBlock(signals: BlockSignalRoute, signal: BlockSignal): Promise<SignalOutcome> {
    if (!(await this.isMasterRunning())) return "failed";
    const command = commandThroughShForEveryLoginShell(signals.commandOnMachine(signal));
    const overOwnChannel = await deliverOnceLauncherIsUp(() => this.#runSignalCommand(command));
    if (overOwnChannel !== "failed") return overOwnChannel;
    return signals.throughAgent(signal);
  }

  async #runSignalCommand(command: string): Promise<SignalOutcome> {
    const run = await runSsh(this.#arguments(["-T"], command), this.#env, signalCommandTimeoutMs);
    if (run.exitCode === 0) return "delivered";
    return run.exitCode === blockNotRunningExitCode ? "notRunning" : "failed";
  }

  #ensureMaster(): Promise<void> {
    this.#masterStarting ??= this.#startMasterUnlessRunning().finally(
      () => (this.#masterStarting = null),
    );
    return this.#masterStarting;
  }

  async #startMasterUnlessRunning(): Promise<void> {
    this.#masterTried = true;
    if (await this.isMasterRunning()) return;
    const master = await runSsh(
      this.#arguments([
        "-o",
        "ControlMaster=auto",
        "-o",
        `ControlPersist=${controlPersistSeconds}`,
        "-N",
        "-f",
      ]),
      this.#env,
    );
    if (master.exitCode !== 0) {
      throw new SshFailure(
        describeSshFailure(this.#failureContext(), master.stderr) ??
          `The connection to ${this.#alias} failed.`,
      );
    }
  }

  #agentProcess(child: ChildProcessWithoutNullStreams): AgentProcess {
    const agent = agentProcessFrom(child);
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-4_000);
    });
    const stderrRead = new Promise<void>((resolve) => child.stderr.once("close", resolve));
    return {
      ...agent,
      diagnostics: null,
      exited: Promise.all([agent.exited, stderrRead]).then(() => undefined),
      describeExit: () =>
        describeSshFailure(this.#failureContext(), stderr) ??
        `The connection to ${this.#alias} was lost.`,
    };
  }

  // ssh exits with 255 both when the remote program was killed by a signal and when the connection
  // failed, so 255 is read as the signal only right after one was sent, over a connection still up.
  async #settleBlockExit(exit: BlockExit, signalsSent: SentSignal[]): Promise<EndedBlock> {
    if (exit.exitCode !== sshFailedExitCode) return { exit };
    if (!(await this.isMasterRunning())) {
      return { exit, lastWords: `\r\nThe connection to ${this.#alias} was lost.\r\n` };
    }
    const lastSignal = signalsSent.at(-1);
    if (lastSignal && Date.now() - lastSignal.at <= this.#signalExitWindowMs) {
      return { exit: { exitCode: null, signal: `SIG${lastSignal.signal}` } };
    }
    return { exit };
  }

  // ssh keeps the first value it is given for an option, so the caller's options come first.
  #arguments(options: string[], remoteCommand?: string): string[] {
    const controlPath = this.#controlSockets.pathFor(this.#alias, this.#configFile);
    return [
      ...(this.#configFile === undefined ? [] : ["-F", this.#configFile]),
      ...options,
      "-o",
      `ControlPath=${controlPath}`,
      "-o",
      "ControlMaster=no",
      ...sharedOptions.flatMap((option) => ["-o", option]),
      "--",
      this.#alias,
      ...(remoteCommand === undefined ? [] : [remoteCommand]),
    ];
  }

  #failureContext(): SshFailureContext {
    const configArguments = this.#configFile === undefined ? [] : ["-F", this.#configFile];
    return {
      alias: this.#alias,
      firstConnectCommand: shellCommand(["ssh", ...configArguments, this.#alias]),
    };
  }
}

interface SentSignal {
  signal: BlockSignal;
  at: number;
}

interface SshRun {
  exitCode: number | null;
  stderr: string;
}

function runSsh(args: string[], env: NodeJS.ProcessEnv, timeoutMs?: number): Promise<SshRun> {
  return new Promise((resolve) => {
    const ssh = spawn("ssh", args, {
      stdio: ["ignore", "ignore", "pipe"],
      env,
      timeout: timeoutMs,
    });
    let stderr = "";
    ssh.stderr.on("data", (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-4_000)));
    ssh.once("error", (error) => resolve({ exitCode: null, stderr: error.message }));
    ssh.once("close", (exitCode) => resolve({ exitCode, stderr }));
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

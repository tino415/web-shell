import type { AgentClientOptions } from "../agent/agentClient";
import { AgentTarget } from "./agentTarget";
import type { ControlSockets } from "./controlSockets";
import { SshConnection } from "./sshConnection";

export interface SshTargetOptions {
  alias: string;
  configFile?: string;
  controlSockets: ControlSockets;
  env?: NodeJS.ProcessEnv;
  agent?: AgentClientOptions;
}

export function sshTargetId(alias: string): string {
  return `ssh:${alias}`;
}

export function createSshTarget(options: SshTargetOptions): AgentTarget {
  const connection = new SshConnection(options);
  return new AgentTarget(
    { id: sshTargetId(options.alias), kind: "ssh", label: options.alias },
    {
      startAgent: () => connection.startAgent(),
      spawnUnderTerminal: (argv, size, signalThroughAgent) =>
        connection.spawnBlock(argv, size, signalThroughAgent),
      close: () => connection.close(),
    },
    { keepSessionsWhenCutOff: true, ...options.agent },
  );
}

import { noBashMessage } from "./sshBootstrap";

export interface SshFailureContext {
  alias: string;
  firstConnectCommand: string;
}

interface KnownFailure {
  says: RegExp;
  explain(context: SshFailureContext): string;
}

const knownFailures: KnownFailure[] = [
  {
    says: new RegExp(noBashMessage),
    explain: ({ alias }) => `${alias} has no bash. web-shell needs bash on the machine.`,
  },
  {
    says: /IDENTIFICATION HAS CHANGED|Host key for .* has changed/,
    explain: ({ alias }) =>
      `The host key of ${alias} has changed. Find out why, then update known_hosts on the server's machine.`,
  },
  {
    says: /Host key verification failed|host key is known for/,
    explain: ({ alias, firstConnectCommand }) =>
      `The host key of ${alias} is not known yet. To accept it, connect once from a terminal on the server's machine: ${firstConnectCommand}`,
  },
  {
    says: /Permission denied|Too many authentication failures|Authentication failed/,
    explain: ({ alias }) =>
      `${alias} refused the login. The server never asks for a password or a passphrase: it needs a key without one, or an ssh agent.`,
  },
  {
    says: /Bad configuration option|Can't open user config file|Bad owner or permissions|line \d+:/,
    explain: ({ alias }) => `The ssh config for ${alias} has an error.`,
  },
  {
    says: /Could not resolve hostname|Connection refused|timed out|No route to host|Network is unreachable|Connection closed by|Connection reset by|kex_exchange_identification|banner exchange/,
    explain: ({ alias }) => `${alias} cannot be reached.`,
  },
];

export function describeSshFailure(context: SshFailureContext, stderr: string): string | undefined {
  return knownFailures.find((failure) => failure.says.test(stderr))?.explain(context);
}

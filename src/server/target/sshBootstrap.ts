import { agentShellArguments } from "../agent/agentScript";
import { commandForEveryLoginShell } from "./shellQuote";

export const noBashMessage = "web-shell: this machine has no bash";

export function agentBootstrapCommand(script: string): string {
  const scriptBytes = Buffer.byteLength(script, "utf8");
  const loadScriptThenServeTheRestOfInput = `IFS= LC_ALL=C read -r -N ${scriptBytes} web_shell_agent_script && eval "$web_shell_agent_script"`;
  const startBash = [
    `command -v bash >/dev/null 2>&1 || { echo "${noBashMessage}" >&2; exit 127; }`,
    `exec bash ${agentShellArguments.join(" ")} -c "$1"`,
  ].join("; ");
  return commandForEveryLoginShell([
    "/bin/sh",
    "-c",
    startBash,
    "web-shell-bootstrap",
    loadScriptThenServeTheRestOfInput,
  ]);
}

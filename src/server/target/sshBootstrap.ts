import { agentShellArguments } from "../agent/agentScript";
import { quoteShellWord, shellCommand } from "./shellQuote";

export const noBashMessage = "web-shell: this machine has no bash";

export function agentBootstrapCommand(script: string): string {
  const scriptBytes = Buffer.byteLength(script, "utf8");
  const loadScriptThenServeTheRestOfInput = `IFS= LC_ALL=C read -r -N ${scriptBytes} web_shell_agent_script && eval "$web_shell_agent_script"`;
  return [
    `command -v bash >/dev/null 2>&1 || { echo ${quoteShellWord(noBashMessage)} >&2; exit 127; }`,
    `exec ${shellCommand(["bash", ...agentShellArguments, "-c", loadScriptThenServeTheRestOfInput])}`,
  ].join("; ");
}

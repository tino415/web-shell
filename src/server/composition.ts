import { homedir } from "node:os";
import { join } from "node:path";
import type { Completer } from "./completion/completer";
import { createCompleter } from "./completion/engine";
import { historyRanking } from "./completion/historyRanking";
import { loadConfig, type Config } from "./config";
import { HistoryFile, historyPath, type History } from "./session/history";
import { ControlSockets } from "./target/controlSockets";
import { createLocalTarget } from "./target/local";
import { createSshTarget } from "./target/ssh";
import { sshConfigHosts } from "./target/sshConfig";
import type { Target } from "./target/target";

export interface ServerParts {
  targets: Target[];
  completer: Completer;
  history: History;
}

export function composeServerParts(config: Config = loadConfig()): ServerParts {
  const history = new HistoryFile(historyPath(config.home));
  return {
    targets: [createLocalTarget({ label: config.machineName }), ...sshTargets(config)],
    completer: createCompleter({ ranking: historyRanking(history) }),
    history,
  };
}

function sshTargets(config: Config): Target[] {
  const controlSockets = new ControlSockets(config.home);
  const file = config.sshConfigFile ?? join(homedir(), ".ssh", "config");
  return sshConfigHosts({ file }).map((alias) =>
    createSshTarget({ alias, configFile: config.sshConfigFile, controlSockets }),
  );
}

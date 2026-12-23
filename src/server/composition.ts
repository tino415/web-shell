import type { Completer } from "./completion/completer";
import { createCompleter } from "./completion/engine";
import { historyRanking } from "./completion/historyRanking";
import { loadConfig, type Config } from "./config";
import { HistoryFile, historyPath, type History } from "./session/history";
import { createLocalTarget } from "./target/local";
import type { Target } from "./target/target";

export interface ServerParts {
  targets: Target[];
  completer: Completer;
  history: History;
}

export function composeServerParts(config: Config = loadConfig()): ServerParts {
  const history = new HistoryFile(historyPath(config.home));
  return {
    targets: [createLocalTarget({ label: config.machineName })],
    completer: createCompleter({ ranking: historyRanking(history) }),
    history,
  };
}

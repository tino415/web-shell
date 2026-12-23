import { join } from "node:path";
import type { Completer } from "./completion/completer";
import { createCompleter } from "./completion/engine";
import { historyRanking } from "./completion/historyRanking";
import { loadConfig, type Config } from "./config";
import { HistoryFile } from "./session/history";
import { createLocalTarget } from "./target/local";
import type { Target } from "./target/target";

export interface ServerParts {
  targets: Target[];
  completer: Completer;
}

export function composeServerParts(config: Config = loadConfig()): ServerParts {
  const history = new HistoryFile(join(config.home, "history.jsonl"));
  return {
    targets: [createLocalTarget()],
    completer: createCompleter({ ranking: historyRanking(history) }),
  };
}

import { emptyCompletion } from "../shared/completion";
import type { Completer } from "./completion/completer";
import { createLocalTarget } from "./target/local";
import type { Target } from "./target/target";

export interface ServerParts {
  targets: Target[];
  completer: Completer;
}

export function composeServerParts(): ServerParts {
  return {
    targets: [createLocalTarget()],
    completer: {
      complete: async (_target, _sessionId, request) => emptyCompletion(request.cursor),
    },
  };
}

import type { CompletionRequest, CompletionResult } from "../../shared/completion";
import type { SessionId } from "../../shared/protocol";
import type { Target } from "../target/target";

export interface Completer {
  complete(
    target: Target,
    sessionId: SessionId,
    request: CompletionRequest,
  ): Promise<CompletionResult>;
}

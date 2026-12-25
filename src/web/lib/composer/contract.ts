import type { CompletionRequest, CompletionResult } from "../../../shared/completion";
import type { HistoryEntry } from "../../../shared/protocol";

export interface ComposerProps {
  line: string;
  folded?: boolean;
  cwd: string;
  home: string | undefined;
  disabled: boolean;
  session?: string;
  savedLines: string[];
  complete(request: CompletionRequest): Promise<CompletionResult>;
  searchHistory(query: string, limit: number): Promise<HistoryEntry[]>;
  onRun(line: string): void;
  onSave(line: string): void;
  onForget(line: string): void;
}

import type { CompletionRequest, CompletionResult } from "../../../shared/completion";
import type { HistoryEntry } from "../../../shared/protocol";
import type { PickedWord } from "../output/picked-word";
import type { SlideList } from "../picker/slide-list";

export interface ComposerProps {
  line: string;
  folded?: boolean;
  cwd: string;
  home: string | undefined;
  disabled: boolean;
  session?: string;
  savedLines: string[];
  pickedWord?: PickedWord;
  commandNames?: readonly string[];
  slideList?: SlideList;
  complete(request: CompletionRequest): Promise<CompletionResult>;
  searchHistory(query: string, limit: number): Promise<HistoryEntry[]>;
  onRun(line: string): void;
  onSave(line: string): void;
  onForget(line: string): void;
}

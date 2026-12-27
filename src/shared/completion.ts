export type CandidateKind =
  "command" | "subcommand" | "flag" | "file" | "directory" | "variable" | "host" | "value";

export type CompletionSource =
  | "commands"
  | "history"
  | "bash-completion"
  | "program"
  | "carapace"
  | "fish"
  | "help"
  | "files"
  | "variables";

export interface Candidate {
  insertText: string;
  label: string;
  description?: string;
  kind: CandidateKind;
  source: CompletionSource;
  appendSpace: boolean;
  usual?: true;
}

export interface CompletionRequest {
  line: string;
  cursor: number;
}

export interface CompletionResult {
  replaceStart: number;
  replaceEnd: number;
  candidates: Candidate[];
  truncated: boolean;
}

export const emptyCompletion = (cursor: number): CompletionResult => ({
  replaceStart: cursor,
  replaceEnd: cursor,
  candidates: [],
  truncated: false,
});

export interface CompletionSourcesFound {
  bashCompletion: boolean;
  carapace: boolean;
  fish: boolean;
}

export interface MachineFacts {
  hostname: string;
  user: string;
  home: string;
  osName: string;
  kernel: string;
  arch: string;
  bashVersion: string;
  commandNames: string[];
  completionSources: CompletionSourcesFound;
}

export type TargetKind = "local" | "ssh";

export type TargetStatus = "disconnected" | "connecting" | "connected" | "failed";

export interface TargetSummary {
  id: string;
  kind: TargetKind;
  label: string;
  status: TargetStatus;
  failure?: string;
  facts?: MachineFacts;
}

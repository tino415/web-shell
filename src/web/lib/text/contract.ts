export interface TextContent {
  readonly version: number;
  text(): string;
  replace(from: number, to: number, insert: string): void;
  undo(): void;
  redo(): void;
}

export interface TextPatch {
  from: number;
  to: number;
  insert: string;
}

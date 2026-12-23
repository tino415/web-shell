import type { SessionId } from "../../shared/protocol";
import type { CompletionContext } from "../../shared/shell";
import type { Target } from "../target/target";

export interface LayerRequest {
  target: Target;
  sessionId: SessionId;
  cwd: string | null;
  context: CompletionContext;
  deadline: Deadline;
}

export class Deadline {
  readonly #endsAt: number;

  constructor(timeLimitMs: number) {
    this.#endsAt = Date.now() + timeLimitMs;
  }

  remainingMs(): number {
    return Math.max(0, this.#endsAt - Date.now());
  }

  hasPassed(): boolean {
    return this.remainingMs() === 0;
  }

  race<T, F>(work: Promise<T>, fallback: F): Promise<T | F> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(fallback), this.remainingMs());
      work.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        () => {
          clearTimeout(timer);
          resolve(fallback);
        },
      );
    });
  }
}

export type RequestStatus = "idle" | "waiting" | "slow" | "ready" | "failed";

export interface Answered<Query, Result> {
  query: Query;
  result: Result;
}

export interface RequestTiming {
  debounceMs: number;
  slowMs: number;
}

export const defaultTiming: RequestTiming = { debounceMs: 70, slowMs: 1500 };

type Settle<Query, Result> = (answer: Answered<Query, Result> | null) => void;

export class LatestRequest<Query, Result> {
  status = $state<RequestStatus>("idle");
  answer = $state.raw<Answered<Query, Result> | null>(null);

  #ticket = 0;
  #debounceTimer: ReturnType<typeof setTimeout> | undefined;
  #slowTimer: ReturnType<typeof setTimeout> | undefined;
  #settleSuperseded: Settle<Query, Result> | null = null;

  constructor(
    private readonly fetch: (query: Query) => Promise<Result>,
    private readonly timing: RequestTiming = defaultTiming,
  ) {}

  ask(query: Query, { now = false } = {}): Promise<Answered<Query, Result> | null> {
    const ticket = this.#supersede();
    this.status = "waiting";
    return new Promise((settle) => {
      this.#settleSuperseded = settle;
      const send = () => void this.#send(query, ticket).then(settle);
      if (now) send();
      else this.#debounceTimer = setTimeout(send, this.timing.debounceMs);
    });
  }

  askAgainUnseen(query: Query): Promise<Answered<Query, Result> | null> {
    const ticket = this.#supersede();
    return new Promise((settle) => {
      this.#settleSuperseded = settle;
      void this.#fetchFor(query, ticket).then(settle);
    });
  }

  cancel(): void {
    this.#supersede();
    this.status = "idle";
  }

  forget(): void {
    this.cancel();
    this.answer = null;
  }

  async #send(query: Query, ticket: number): Promise<Answered<Query, Result> | null> {
    this.#slowTimer = setTimeout(() => {
      if (ticket === this.#ticket) this.status = "slow";
    }, this.timing.slowMs);
    const answer = await this.#fetchFor(query, ticket);
    if (ticket === this.#ticket) clearTimeout(this.#slowTimer);
    return answer;
  }

  async #fetchFor(query: Query, ticket: number): Promise<Answered<Query, Result> | null> {
    try {
      const result = await this.fetch(query);
      if (ticket !== this.#ticket) return null;
      this.answer = { query, result };
      this.status = "ready";
      return this.answer;
    } catch {
      if (ticket === this.#ticket) this.status = "failed";
      return null;
    }
  }

  #supersede(): number {
    clearTimeout(this.#debounceTimer);
    clearTimeout(this.#slowTimer);
    this.#settleSuperseded?.(null);
    this.#settleSuperseded = null;
    return ++this.#ticket;
  }
}

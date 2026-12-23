export interface AttemptBudget {
  burst: number;
  refillMs: number;
}

interface Bucket {
  attempts: number;
  countedAt: number;
}

const addressesKept = 1024;

export class AttemptLimit {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly budget: AttemptBudget,
    private readonly now: () => number,
  ) {}

  take(address: string): boolean {
    const bucket = this.refilled(address);
    if (bucket.attempts < 1) return false;
    bucket.attempts -= 1;
    return true;
  }

  giveBack(address: string, attempts: number): void {
    const bucket = this.refilled(address);
    bucket.attempts = Math.min(this.budget.burst, bucket.attempts + attempts);
  }

  private refilled(address: string): Bucket {
    if (this.buckets.size > addressesKept) this.forgetFullBuckets();
    const now = this.now();
    const known = this.buckets.get(address);
    const attempts = known
      ? Math.min(this.budget.burst, known.attempts + (now - known.countedAt) / this.budget.refillMs)
      : this.budget.burst;
    const bucket = { attempts, countedAt: now };
    this.buckets.set(address, bucket);
    return bucket;
  }

  private forgetFullBuckets(): void {
    const now = this.now();
    for (const [address, bucket] of this.buckets) {
      const attempts = bucket.attempts + (now - bucket.countedAt) / this.budget.refillMs;
      if (attempts >= this.budget.burst) this.buckets.delete(address);
    }
  }
}

import { randomToken } from "./secrets";
import type { EnrollGrant } from "./enroll-codes";

export const challengeLifetimeMs = 5 * 60_000;
const maxPendingChallenges = 64;

export type Ceremony = { kind: "login" } | { kind: "enroll"; grant: EnrollGrant };

interface PendingChallenge {
  ceremony: Ceremony;
  expiresAt: number;
}

export class Challenges {
  private readonly pending = new Map<string, PendingChallenge>();

  constructor(private readonly now: () => number) {}

  issue(ceremony: Ceremony): string {
    this.forgetExpired();
    if (this.pending.size >= maxPendingChallenges) {
      this.pending.delete(this.pending.keys().next().value!);
    }
    const challenge = randomToken();
    this.pending.set(challenge, { ceremony, expiresAt: this.now() + challengeLifetimeMs });
    return challenge;
  }

  take<K extends Ceremony["kind"]>(
    challenge: string,
    kind: K,
  ): Extract<Ceremony, { kind: K }> | undefined {
    const pending = this.pending.get(challenge);
    this.pending.delete(challenge);
    if (!pending || pending.expiresAt <= this.now() || pending.ceremony.kind !== kind) {
      return undefined;
    }
    return pending.ceremony as Extract<Ceremony, { kind: K }>;
  }

  private forgetExpired(): void {
    for (const [challenge, pending] of this.pending) {
      if (pending.expiresAt <= this.now()) this.pending.delete(challenge);
    }
  }
}

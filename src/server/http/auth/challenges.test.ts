import { expect, test } from "vitest";
import { challengeLifetimeMs, Challenges, maxPendingChallenges } from "./challenges";

function fullStore(clock: { time: number }) {
  const challenges = new Challenges(() => clock.time);
  const issued = Array.from({ length: maxPendingChallenges }, () =>
    challenges.issue({ kind: "login" }),
  );
  return { challenges, issued };
}

test("a full store refuses a new challenge and keeps the pending ones", () => {
  const clock = { time: 0 };
  const { challenges, issued } = fullStore(clock);

  expect(challenges.issue({ kind: "login" })).toBeUndefined();
  expect(challenges.take(issued[0]!, "login")).toEqual({ kind: "login" });
});

test("expired challenges make room for new ones", () => {
  const clock = { time: 0 };
  const { challenges } = fullStore(clock);
  clock.time = challengeLifetimeMs;

  expect(challenges.issue({ kind: "login" })).toEqual(expect.any(String));
});

test("a taken challenge makes room for a new one", () => {
  const clock = { time: 0 };
  const { challenges, issued } = fullStore(clock);
  challenges.take(issued[5]!, "login");

  expect(challenges.issue({ kind: "login" })).toEqual(expect.any(String));
});

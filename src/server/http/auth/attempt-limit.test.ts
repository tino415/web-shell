import { expect, test } from "vitest";
import { AttemptLimit } from "./attempt-limit";

const budget = { burst: 3, refillMs: 1000 };

test("an address gets its burst, then waits for the refill", () => {
  let now = 0;
  const limit = new AttemptLimit(budget, () => now);

  expect([1, 2, 3, 4].map(() => limit.take("10.0.0.1"))).toEqual([true, true, true, false]);
  now = 999;
  expect(limit.take("10.0.0.1")).toBe(false);
  now = 1000;
  expect(limit.take("10.0.0.1")).toBe(true);
  expect(limit.take("10.0.0.1")).toBe(false);
});

test("each address has a budget of its own", () => {
  const limit = new AttemptLimit(budget, () => 0);
  for (let attempt = 0; attempt < 3; attempt++) limit.take("10.0.0.1");

  expect(limit.take("10.0.0.2")).toBe(true);
});

test("a long pause refills no more than the burst", () => {
  let now = 0;
  const limit = new AttemptLimit(budget, () => now);
  now = 60_000;

  expect([1, 2, 3, 4].map(() => limit.take("10.0.0.1"))).toEqual([true, true, true, false]);
});

test("attempts given back are usable again, up to the burst", () => {
  const limit = new AttemptLimit(budget, () => 0);
  for (let attempt = 0; attempt < 3; attempt++) limit.take("10.0.0.1");
  limit.giveBack("10.0.0.1", 2);
  limit.giveBack("10.0.0.1", 2);

  expect([1, 2, 3, 4].map(() => limit.take("10.0.0.1"))).toEqual([true, true, true, false]);
});

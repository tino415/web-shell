import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LatestRequest } from "./latest-request.svelte";

interface Pending {
  query: string;
  resolve(result: string): void;
  reject(error: Error): void;
}

function controlledFetch() {
  const pending: Pending[] = [];
  const fetch = vi.fn(
    (query: string) =>
      new Promise<string>((resolve, reject) => pending.push({ query, resolve, reject })),
  );
  return { fetch, pending };
}

const timing = { debounceMs: 50, slowMs: 1000 };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("LatestRequest", () => {
  test("waits for the debounce before asking", async () => {
    const { fetch } = controlledFetch();
    const request = new LatestRequest(fetch, timing);
    void request.ask("a");
    expect(request.status).toBe("waiting");
    expect(fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);
    expect(fetch).toHaveBeenCalledWith("a");
  });

  test("asks at once when told to", () => {
    const { fetch } = controlledFetch();
    void new LatestRequest(fetch, timing).ask("a", { now: true });
    expect(fetch).toHaveBeenCalledWith("a");
  });

  test("asks within the debounce collapse into the last one", async () => {
    const { fetch } = controlledFetch();
    const request = new LatestRequest(fetch, timing);
    const first = request.ask("g");
    void request.ask("gi");
    void request.ask("git");
    await vi.advanceTimersByTimeAsync(50);
    expect(fetch.mock.calls).toEqual([["git"]]);
    await expect(first).resolves.toBeNull();
  });

  test("keeps the answer and resolves with it", async () => {
    const { fetch, pending } = controlledFetch();
    const request = new LatestRequest(fetch, timing);
    const answered = request.ask("a", { now: true });
    pending[0]!.resolve("A");
    await expect(answered).resolves.toEqual({ query: "a", result: "A" });
    expect(request.answer).toEqual({ query: "a", result: "A" });
    expect(request.status).toBe("ready");
  });

  test("drops a stale answer that arrives after a newer one", async () => {
    const { fetch, pending } = controlledFetch();
    const request = new LatestRequest(fetch, timing);
    const older = request.ask("a", { now: true });
    const newer = request.ask("ab", { now: true });
    pending[1]!.resolve("AB");
    await newer;
    pending[0]!.resolve("A");
    await expect(older).resolves.toBeNull();
    expect(request.answer).toEqual({ query: "ab", result: "AB" });
  });

  test("a stale answer arriving first is not shown", async () => {
    const { fetch, pending } = controlledFetch();
    const request = new LatestRequest(fetch, timing);
    void request.ask("a", { now: true });
    void request.ask("ab", { now: true });
    pending[0]!.resolve("A");
    await vi.advanceTimersByTimeAsync(0);
    expect(request.answer).toBeNull();
    expect(request.status).toBe("waiting");
  });

  test("a failure is a quiet state, and a stale failure is ignored", async () => {
    const { fetch, pending } = controlledFetch();
    const request = new LatestRequest(fetch, timing);
    void request.ask("a", { now: true });
    const latest = request.ask("ab", { now: true });
    pending[0]!.reject(new Error("gone"));
    await vi.advanceTimersByTimeAsync(0);
    expect(request.status).toBe("waiting");
    pending[1]!.reject(new Error("gone"));
    await expect(latest).resolves.toBeNull();
    expect(request.status).toBe("failed");
  });

  test("an answer that takes long is marked slow, then ready", async () => {
    const { fetch, pending } = controlledFetch();
    const request = new LatestRequest(fetch, timing);
    void request.ask("a", { now: true });
    await vi.advanceTimersByTimeAsync(999);
    expect(request.status).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1);
    expect(request.status).toBe("slow");
    pending[0]!.resolve("A");
    await vi.advanceTimersByTimeAsync(0);
    expect(request.status).toBe("ready");
  });

  test("a superseded slow request does not mark the new one slow", async () => {
    const { fetch } = controlledFetch();
    const request = new LatestRequest(fetch, timing);
    void request.ask("a", { now: true });
    await vi.advanceTimersByTimeAsync(900);
    void request.ask("ab");
    await vi.advanceTimersByTimeAsync(200);
    expect(request.status).toBe("waiting");
  });

  describe("asking again unseen", () => {
    async function answered() {
      const { fetch, pending } = controlledFetch();
      const request = new LatestRequest(fetch, timing);
      void request.ask("a", { now: true });
      pending[0]!.resolve("A");
      await vi.advanceTimersByTimeAsync(0);
      return { request, pending };
    }

    test("keeps the answer and stays ready, however slow, until the fresh one is in", async () => {
      const { request, pending } = await answered();
      const again = request.askAgainUnseen("a");
      await vi.advanceTimersByTimeAsync(5000);
      expect(request.status).toBe("ready");
      expect(request.answer?.result).toBe("A");
      pending[1]!.resolve("A2");
      await expect(again).resolves.toEqual({ query: "a", result: "A2" });
      expect(request.answer?.result).toBe("A2");
    });

    test("is dropped by a newer question", async () => {
      const { request, pending } = await answered();
      const again = request.askAgainUnseen("a");
      void request.ask("b", { now: true });
      pending[1]!.resolve("A2");
      await expect(again).resolves.toBeNull();
      expect(request.status).toBe("waiting");
    });
  });

  test("cancel drops what is in flight", async () => {
    const { fetch, pending } = controlledFetch();
    const request = new LatestRequest(fetch, timing);
    void request.ask("a", { now: true });
    request.cancel();
    pending[0]!.resolve("A");
    await vi.advanceTimersByTimeAsync(0);
    expect(request.answer).toBeNull();
    expect(request.status).toBe("idle");
  });
});

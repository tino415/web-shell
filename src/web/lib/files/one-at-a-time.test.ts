import { describe, expect, it, vi } from "vitest";
import { oneAtATime } from "./one-at-a-time";

describe("oneAtATime", () => {
  it("sends only the newest of the queries made while one runs", async () => {
    const running = Promise.withResolvers<string>();
    const fetch = vi.fn(async (query: string) => (query === "a" ? running.promise : query));
    const { ask } = oneAtATime(fetch);
    const first = ask("a");
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith("a"));
    const skipped = expect(ask("b")).rejects.toThrow("the query lost its turn");
    const last = ask("c");
    running.resolve("a");
    await skipped;
    expect(await Promise.all([first, last])).toEqual(["a", "c"]);
    expect(fetch.mock.calls).toEqual([["a"], ["c"]]);
  });

  it("drops the query that waits and still sends the next one", async () => {
    const running = Promise.withResolvers<string>();
    const fetch = vi.fn(async (query: string) => (query === "a" ? running.promise : query));
    const { ask, dropWaiting } = oneAtATime(fetch);
    const first = ask("a");
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith("a"));
    const dropped = expect(ask("b")).rejects.toThrow("the query lost its turn");
    dropWaiting();
    running.resolve("a");
    await dropped;
    expect(await first).toBe("a");
    expect(await ask("c")).toBe("c");
    expect(fetch.mock.calls).toEqual([["a"], ["c"]]);
  });

  it("sends the next query after one that failed", async () => {
    const fetch = vi.fn(async (query: string) => {
      if (query === "a") throw new Error("gone");
      return query;
    });
    const { ask } = oneAtATime(fetch);
    await expect(ask("a")).rejects.toThrow("gone");
    expect(await ask("b")).toBe("b");
  });
});

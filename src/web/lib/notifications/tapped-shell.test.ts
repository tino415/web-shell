import { afterEach, describe, expect, it, vi } from "vitest";
import { followTappedShells, takeTappedShell } from "./tapped-shell";

afterEach(() => {
  history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("the shell in the address", () => {
  it("is taken out of it, and nothing else is", () => {
    history.replaceState({ kept: true }, "", "/?shell=s%2F1&other=x#end");
    expect(takeTappedShell()).toBe("s/1");
    expect(location.pathname + location.search + location.hash).toBe("/?other=x#end");
    expect(history.state).toEqual({ kept: true });
    expect(takeTappedShell()).toBeUndefined();
  });

  it("is none when it is empty", () => {
    history.replaceState(null, "", "/?shell=");
    expect(takeTappedShell()).toBeUndefined();
    expect(location.search).toBe("");
  });
});

describe("a shell tapped while the app is open", () => {
  it("is told by the worker until nobody listens", () => {
    const serviceWorker = new EventTarget();
    vi.stubGlobal("navigator", { serviceWorker });
    const show = vi.fn();
    const stop = followTappedShells(show);
    const tell = (data: unknown) => {
      serviceWorker.dispatchEvent(new MessageEvent("message", { data }));
    };

    tell({ type: "showShell", sessionId: "s1" });
    tell({ type: "something else" });
    tell(null);
    stop();
    tell({ type: "showShell", sessionId: "s2" });
    expect(show.mock.calls).toEqual([["s1"]]);
  });

  it("is never told in a browser without workers", () => {
    vi.stubGlobal("navigator", {});
    expect(() => followTappedShells(vi.fn())()).not.toThrow();
  });
});

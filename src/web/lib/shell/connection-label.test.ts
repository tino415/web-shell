import { describe, expect, it } from "vitest";
import { connectionLabel, unreachableSentence } from "./connection-label";

describe("connectionLabel", () => {
  it("names each state of the connection", () => {
    expect(connectionLabel({ kind: "open" })).toBe("Connected");
    expect(connectionLabel({ kind: "connecting" })).toBe("Connecting…");
    expect(connectionLabel({ kind: "loggedOut" })).toBe("Logged out");
    expect(connectionLabel({ kind: "waiting", retryAt: 4_200 })).toBe("Not connected");
    expect(connectionLabel({ kind: "stopped" })).toBe("Not connected");
  });
});

describe("unreachableSentence", () => {
  it("counts down to the next attempt", () => {
    expect(unreachableSentence({ kind: "waiting", retryAt: 4_200 }, 1_000)).toBe(
      "Cannot reach the server. Trying again in 4s.",
    );
  });

  it("says it is trying while an attempt runs", () => {
    expect(unreachableSentence({ kind: "waiting", retryAt: 1_000 }, 1_000)).toBe(
      "Cannot reach the server. Trying again…",
    );
    expect(unreachableSentence({ kind: "connecting" }, 1_000)).toBe(
      "Cannot reach the server. Trying again…",
    );
  });
});

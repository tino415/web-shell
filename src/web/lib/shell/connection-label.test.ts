import { describe, expect, it } from "vitest";
import { connectionLabel } from "./connection-label";

describe("connectionLabel", () => {
  it("names each state of the connection", () => {
    expect(connectionLabel({ kind: "open" }, 0)).toBe("Connected");
    expect(connectionLabel({ kind: "connecting" }, 0)).toBe("Connecting…");
    expect(connectionLabel({ kind: "loggedOut" }, 0)).toBe("Logged out");
    expect(connectionLabel({ kind: "stopped" }, 0)).toBe("Not connected");
  });

  it("counts down to the next attempt", () => {
    expect(connectionLabel({ kind: "waiting", retryAt: 4_200 }, 1_000)).toBe(
      "Not connected, retrying in 4s",
    );
    expect(connectionLabel({ kind: "waiting", retryAt: 1_000 }, 1_000)).toBe("Not connected");
  });
});

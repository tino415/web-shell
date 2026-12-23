import { describe, expect, it } from "vitest";
import { enrollPasskey, fetchAuthState, logInWithPasskey, type AuthDependencies } from "./auth-api";

type Route = (body: unknown) => { status: number; json: unknown };

function fakeServer(routes: Record<string, Route>) {
  const calls: { path: string; body: unknown }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const path = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, body });
    const route = routes[path];
    if (!route) return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    const { status, json } = route(body);
    return new Response(JSON.stringify(json), { status });
  };
  return { calls, fetch };
}

function deps(fetch: typeof globalThis.fetch, overrides: Partial<AuthDependencies> = {}) {
  return {
    fetch,
    startRegistration: async () => ({ id: "cred", kind: "registration" }),
    startAuthentication: async () => ({ id: "cred", kind: "authentication" }),
    ...overrides,
  } as unknown as AuthDependencies;
}

describe("auth api", () => {
  it("reads whether the browser is logged in", async () => {
    const server = fakeServer({
      "/api/auth/state": () => ({ status: 200, json: { hasPasskeys: true, loggedIn: false } }),
    });
    await expect(fetchAuthState(deps(server.fetch))).resolves.toEqual({
      hasPasskeys: true,
      loggedIn: false,
    });
  });

  it("enrolls with the code and sends the passkey back with its challenge", async () => {
    const server = fakeServer({
      "/api/auth/enroll/options": () => ({ status: 200, json: { challenge: "c1" } }),
      "/api/auth/enroll/verify": () => ({ status: 200, json: { loggedIn: true } }),
    });
    await enrollPasskey("ABCD", deps(server.fetch));
    expect(server.calls).toEqual([
      { path: "/api/auth/enroll/options", body: { code: "ABCD" } },
      {
        path: "/api/auth/enroll/verify",
        body: { challenge: "c1", response: { id: "cred", kind: "registration" } },
      },
    ]);
  });

  it("says what to do when the code is wrong", async () => {
    const server = fakeServer({
      "/api/auth/enroll/options": () => ({
        status: 403,
        json: { error: "the enroll code is wrong or expired" },
      }),
    });
    await expect(enrollPasskey("nope", deps(server.fetch))).rejects.toThrow(
      "This code is wrong or has expired. Run web-shell enroll on the machine for a new one.",
    );
  });

  it("says the prompt was closed when the person cancels the passkey", async () => {
    const server = fakeServer({
      "/api/auth/login/options": () => ({ status: 200, json: { challenge: "c2" } }),
    });
    const cancelled = Object.assign(new Error("cancelled"), { name: "NotAllowedError" });
    const failing = deps(server.fetch, {
      startAuthentication: async () => {
        throw cancelled;
      },
    });
    await expect(logInWithPasskey(failing)).rejects.toThrow(
      "The passkey prompt was closed. Try again.",
    );
  });

  it("says the server cannot be reached when the network fails", async () => {
    const offline = deps(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(fetchAuthState(offline)).rejects.toThrow("The server cannot be reached");
  });
});

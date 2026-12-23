import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { cookieOf, startTestServer, type TestServer } from "../test-support";

let server: TestServer;

beforeEach(async () => {
  server = await startTestServer();
});

afterEach(async () => {
  await server.close();
});

const minutes = 60_000;
const days = 24 * 60 * minutes;

async function authState(cookie?: string) {
  const response = await server.get("/api/auth/state", cookie ? { Cookie: cookie } : {});
  return response.json();
}

async function modeOf(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

describe("the enroll code", () => {
  test("a fresh code enrolls a passkey and logs the browser in", async () => {
    expect(await authState()).toEqual({ hasPasskeys: false, loggedIn: false });

    const response = await server.enroll(await server.issueCode());

    expect(response.status).toBe(200);
    expect(await authState(cookieOf(response))).toEqual({ hasPasskeys: true, loggedIn: true });
  });

  test("it is stored hashed in a private file", async () => {
    const code = await server.issueCode();
    const path = join(server.home, "enroll-code.json");
    const stored = await readFile(path, "utf8");

    expect(code).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(code.replaceAll("-", ""));
    expect(await modeOf(path)).toBe(0o600);
  });

  test("a wrong code is refused", async () => {
    await server.issueCode();
    const response = await server.post("/api/auth/enroll/options", { code: "AAAA-AAAA-AAAA-AAAA" });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "the enroll code is wrong or expired" });
  });

  test("the code is accepted in lower case and without dashes", async () => {
    const code = await server.issueCode();
    const response = await server.enroll(code.toLowerCase().replaceAll("-", ""));

    expect(response.status).toBe(200);
  });

  test("a code expires after ten minutes", async () => {
    const code = await server.issueCode();
    server.clock.advance(10 * minutes);

    expect((await server.enroll(code)).status).toBe(403);
  });

  test("a code is still good just before ten minutes", async () => {
    const code = await server.issueCode();
    server.clock.advance(10 * minutes - 1);

    expect((await server.enroll(code)).status).toBe(200);
  });

  test("a code works once", async () => {
    const code = await server.issueCode();
    expect((await server.enroll(code, "phone")).status).toBe(200);

    expect((await server.enroll(code, "desktop")).status).toBe(403);
  });

  test("wrong tries from anyone leave the code usable", async () => {
    const code = await server.issueCode();
    for (let attempt = 0; attempt < 10; attempt++) {
      await server.post("/api/auth/enroll/options", { code: "WRONG" });
    }

    expect((await server.enroll(code)).status).toBe(200);
  });

  test("wrong tries are slowed down to a few a minute", async () => {
    await server.issueCode();
    const wrongTry = () => server.post("/api/auth/enroll/options", { code: "WRONG" });
    for (let attempt = 0; attempt < 30; attempt++) expect((await wrongTry()).status).toBe(403);

    const refused = await wrongTry();
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({
      error: "too many attempts, wait a minute and try again",
    });
    server.clock.advance(minutes);
    expect((await wrongTry()).status).toBe(403);
  });

  test("an enrollment that logs in gives its attempts back", async () => {
    const strict = await startTestServer({
      options: { authAttempts: { burst: 2, refillMs: 60 * minutes } },
    });
    const answers = [];
    for (const device of ["phone", "tablet", "desktop"]) {
      answers.push((await strict.enroll(await strict.issueCode(), device)).status);
    }
    await strict.close();

    expect(answers).toEqual([200, 200, 200]);
  });

  test("the 65th passkey is refused, since a browser takes a list of 64 at most", async () => {
    for (let device = 1; device <= 64; device += 1) {
      await server.enrolledLogin(`device-${device}`);
    }
    const refused = await server.enroll(await server.issueCode(), "device-65");

    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: "64 passkeys are enrolled, which is the most a browser accepts",
    });
    expect((await server.logIn("device-64")).status).toBe(200);
  });

  test("a code issued while the server runs is picked up", async () => {
    await server.enrolledLogin("phone");
    const second = await server.enroll(await server.issueCode(), "desktop");

    expect(second.status).toBe(200);
  });

  test("enrolling without any code is refused", async () => {
    const response = await server.post("/api/auth/enroll/options", { code: "ABCD" });

    expect(response.status).toBe(403);
  });
});

describe("the login cookie", () => {
  test("is HttpOnly, SameSite=Strict, Path=/ and lasts 30 days", async () => {
    const response = await server.enroll(await server.issueCode());
    const setCookie = response.headers.getSetCookie()[0]!;
    const attributes = setCookie.split("; ").slice(1);

    expect(setCookie).toMatch(/^web-shell-login=[A-Za-z0-9_-]{43};/);
    expect(attributes).toEqual(
      expect.arrayContaining(["HttpOnly", "SameSite=Strict", "Path=/", "Max-Age=2592000"]),
    );
    expect(attributes).not.toContain("Secure");
  });

  test("is Secure with a host-only name on an https origin", async () => {
    const httpsServer = await startTestServer({
      config: { origin: "https://shell.test", secureCookies: true },
    });
    const code = await httpsServer.issueCode();
    const options = await httpsServer.post(
      "/api/auth/enroll/options",
      { code },
      { Origin: "https://shell.test" },
    );
    const { challenge } = (await options.json()) as { challenge: string };
    const response = await httpsServer.post(
      "/api/auth/enroll/verify",
      { challenge, response: { id: "phone", challenge } },
      { Origin: "https://shell.test" },
    );
    await httpsServer.close();

    const setCookie = response.headers.getSetCookie()[0]!;
    expect(setCookie).toMatch(/^__Host-web-shell-login=/);
    expect(setCookie.split("; ")).toEqual(
      expect.arrayContaining(["Secure", "HttpOnly", "SameSite=Strict", "Path=/"]),
    );
  });

  test("the server keeps only a hash of the token", async () => {
    const cookie = await server.enrolledLogin();
    const token = cookie.split("=")[1]!;
    const stored = await readFile(join(server.home, "logins.json"), "utf8");

    expect(stored).not.toContain(token);
  });

  test("an unknown token is not a login", async () => {
    await server.enrolledLogin();

    expect(await authState("web-shell-login=forged")).toEqual({
      hasPasskeys: true,
      loggedIn: false,
    });
  });

  test("the login slides: it lasts 30 days after the last use", async () => {
    const cookie = await server.enrolledLogin();
    server.clock.advance(29 * days);
    expect((await authState(cookie)).loggedIn).toBe(true);
    server.clock.advance(29 * days);
    expect((await authState(cookie)).loggedIn).toBe(true);
    server.clock.advance(30 * days);

    expect((await authState(cookie)).loggedIn).toBe(false);
  });

  test("logins survive a restart", async () => {
    const cookie = await server.enrolledLogin();

    await server.restart();

    expect(await authState(cookie)).toEqual({ hasPasskeys: true, loggedIn: true });
  });

  test("logout ends the login", async () => {
    const cookie = await server.enrolledLogin();
    const response = await server.post("/api/auth/logout", {}, { Cookie: cookie });

    expect(response.headers.getSetCookie()[0]).toMatch(/^web-shell-login=;.*Max-Age=0/);
    expect((await authState(cookie)).loggedIn).toBe(false);
  });
});

describe("files", () => {
  test("the home directory is private and the secrets in it are owner only", async () => {
    await server.enrolledLogin();

    expect(await modeOf(server.home)).toBe(0o700);
    expect(await modeOf(join(server.home, "passkeys.json"))).toBe(0o600);
    expect(await modeOf(join(server.home, "logins.json"))).toBe(0o600);
  });
});

describe("login with a passkey", () => {
  test("an enrolled passkey logs a browser in", async () => {
    await server.enrolledLogin("phone");

    const response = await server.logIn("phone");

    expect(response.status).toBe(200);
    expect(await authState(cookieOf(response))).toEqual({ hasPasskeys: true, loggedIn: true });
  });

  test("login options are refused while no passkey exists", async () => {
    expect((await server.post("/api/auth/login/options")).status).toBe(403);
  });

  test("a passkey that was never enrolled is refused", async () => {
    await server.enrolledLogin("phone");

    expect((await server.logIn("stranger")).status).toBe(403);
  });

  test("a challenge works once", async () => {
    await server.enrolledLogin("phone");
    const options = await server.post("/api/auth/login/options");
    const { challenge } = (await options.json()) as { challenge: string };
    const verify = () =>
      server.post("/api/auth/login/verify", {
        challenge,
        response: { id: "phone", challenge, key: "key-of-phone" },
      });

    expect((await verify()).status).toBe(200);
    expect((await verify()).status).toBe(403);
  });

  test("a challenge expires", async () => {
    await server.enrolledLogin("phone");
    const options = await server.post("/api/auth/login/options");
    const { challenge } = (await options.json()) as { challenge: string };
    server.clock.advance(5 * minutes);

    const response = await server.post("/api/auth/login/verify", {
      challenge,
      response: { id: "phone", challenge, key: "key-of-phone" },
    });
    expect(response.status).toBe(403);
  });

  test("a login challenge does not enroll", async () => {
    await server.enrolledLogin("phone");
    await server.issueCode();
    const options = await server.post("/api/auth/login/options");
    const { challenge } = (await options.json()) as { challenge: string };

    const response = await server.post("/api/auth/enroll/verify", {
      challenge,
      response: { id: "intruder", challenge },
    });
    expect(response.status).toBe(403);
  });

  test("while the pending challenges fill the store, a new one is refused", async () => {
    const roomy = await startTestServer({
      options: { authAttempts: { burst: 1000, refillMs: 1 } },
    });
    await roomy.enrolledLogin("phone");
    const options = () => roomy.post("/api/auth/login/options");
    const pending = await options();
    for (let attempt = 1; attempt < 64; attempt++) await options();

    const refused = await options();
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({
      error: "too many logins are pending, try again in a few minutes",
    });
    const { challenge } = (await pending.json()) as { challenge: string };
    const verified = await roomy.post("/api/auth/login/verify", {
      challenge,
      response: { id: "phone", challenge, key: "key-of-phone" },
    });
    await roomy.close();
    expect(verified.status).toBe(200);
  });

  test("a malformed body is a bad request", async () => {
    const response = await server.post("/api/auth/login/verify", { challenge: 1 });

    expect(response.status).toBe(400);
  });
});

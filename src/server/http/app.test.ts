import { request as httpRequest } from "node:http";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { startTestServer, testOrigin, type TestServer } from "./test-support";

let server: TestServer;

beforeEach(async () => {
  server = await startTestServer();
});

afterEach(async () => {
  await server.close();
});

test("the health route answers without a login", async () => {
  const response = await server.get("/api/health");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect(response.headers.get("cache-control")).toBe("no-store");
});

describe("security headers", () => {
  test.each(["/api/health", "/api/missing", "/", "/assets/index-AbC123xy.js", "/nothing.png"])(
    "are on %s",
    async (path) => {
      const response = await server.get(path);
      const policy = response.headers.get("content-security-policy");

      expect(policy).toContain("script-src 'self'");
      expect(policy).toContain("connect-src 'self'");
      expect(policy).toContain("style-src 'self' 'unsafe-inline'");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).toContain("default-src 'self'");
      expect(policy).not.toContain("unsafe-eval");
      expect(response.headers.get("x-frame-options")).toBe("DENY");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    },
  );

  test("an https origin adds strict transport security", async () => {
    const httpsServer = await startTestServer({
      config: { origin: "https://shell.test", secureCookies: true },
    });
    const response = await httpsServer.get("/api/health");
    await httpsServer.close();

    expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
  });
});

describe("the page", () => {
  test("hashed assets are cached for long", async () => {
    const response = await server.get("/assets/index-AbC123xy.js");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("console.log('page')");
    expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  });

  test.each(["/", "/index.html", "/sw.js", "/manifest.webmanifest"])(
    "%s is never cached",
    async (path) => {
      const response = await server.get(path);

      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-cache");
    },
  );

  test("a page route falls back to index.html", async () => {
    const response = await server.get("/enroll");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await response.text()).toContain("<title>web-shell</title>");
  });

  test("a missing asset is not found", async () => {
    expect((await server.get("/assets/missing.js")).status).toBe(404);
  });

  test("a path cannot leave the page directory", async () => {
    for (const path of ["/..%2f..%2fetc%2fpasswd", "/%2e%2e/%2e%2e/etc/passwd", "/.%2e/x.txt"]) {
      const response = await server.get(path);
      expect(await response.text()).not.toContain("root:");
      expect(response.status).not.toBe(500);
    }
  });
});

describe("the login gate", () => {
  test("every other api route needs a login", async () => {
    const response = await server.get("/api/sessions");

    expect(response.status).toBe(401);
  });

  test("a logged in browser gets through to the route", async () => {
    const cookie = await server.enrolledLogin();
    const response = await server.get("/api/sessions", { Cookie: cookie });

    expect(response.status).toBe(404);
  });
});

describe("the origin rule", () => {
  const postRoutes = [
    "/api/auth/enroll/options",
    "/api/auth/enroll/verify",
    "/api/auth/login/options",
    "/api/auth/login/verify",
    "/api/auth/logout",
    "/api/anything",
    "/",
  ];

  test.each(postRoutes)("POST %s without an Origin is refused", async (path) => {
    const response = await fetch(server.url + path, { method: "POST", body: "{}" });

    expect(response.status).toBe(403);
  });

  test.each(postRoutes)("POST %s from another origin is refused", async (path) => {
    const response = await server.post(path, {}, { Origin: "http://evil.test" });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "foreign origin" });
  });

  test("the same origin with a different port is foreign", async () => {
    const response = await server.post("/api/auth/logout", {}, { Origin: "http://shell.test" });

    expect(response.status).toBe(403);
  });

  test("the configured origin passes", async () => {
    const response = await server.post("/api/auth/logout", {}, { Origin: testOrigin });

    expect(response.status).toBe(200);
  });
});

describe("the host rule", () => {
  test("a request naming another host is refused", async () => {
    const response = await getWithHost("/api/health", `evil.test:${server.server.port}`);

    expect(response).toEqual({ status: 403, body: JSON.stringify({ error: "unknown host" }) });
  });

  test.each(["shell.test:7482", "SHELL.test:7482"])(
    "the configured origin's host %s passes",
    async (host) => {
      expect((await getWithHost("/api/health", host)).status).toBe(200);
    },
  );

  test("the origin's host on another port is refused", async () => {
    expect((await getWithHost("/api/health", "shell.test:7483")).status).toBe(403);
  });

  test.each(["localhost", "127.0.0.1"])("%s at the listening port passes", async (name) => {
    expect((await getWithHost("/api/health", `${name}:${server.server.port}`)).status).toBe(200);
  });
});

function getWithHost(path: string, host: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      { host: "127.0.0.1", port: server.server.port, path, headers: { Host: host } },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (body += chunk));
        response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
      },
    );
    request.on("error", reject);
    request.end();
  });
}

import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import type { AttemptLimit } from "./auth/attempt-limit";
import type { Auth } from "./auth/auth";
import { authRoutes } from "./auth/auth-routes";
import type { LoginCookie } from "./auth/login-cookie";
import type { Login } from "./auth/logins";
import type { KnownHosts } from "./known-hosts";
import { securityHeaders } from "./security-headers";
import { servePage } from "./static-files";

export interface AppOptions {
  origin: string;
  knownHosts: KnownHosts;
  auth: Auth;
  authAttempts: AttemptLimit;
  cookie: LoginCookie;
  webRoot: string;
  onLogout: (login: Login) => void;
}

export type AppEnv = { Variables: { login: Login } };

export function createApp(options: AppOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.onError((error, c) => {
    console.error("web-shell:", error instanceof Error ? error.message : error);
    return c.json({ error: "internal error" }, 500);
  });

  app.use(securityHeaders({ https: options.origin.startsWith("https:") }));
  app.use(refuseUnknownHost(options.knownHosts));
  app.use(refuseForeignOriginOnStateChange(options.origin));
  app.use("/api/*", noStore, bodyLimit({ maxSize: 64 * 1024 }));

  app.get("/api/health", (c) => c.json({ ok: true }));
  app.route("/api/auth", authRoutes({ ...options, attempts: options.authAttempts }));

  app.use("/api/*", requireLogin(options));
  app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

  app.get("*", servePage(options.webRoot));
  return app;
}

function refuseUnknownHost(knownHosts: KnownHosts): MiddlewareHandler {
  return async (c, next) => {
    if (!knownHosts.allows(c.req.header("host"))) return c.json({ error: "unknown host" }, 403);
    await next();
  };
}

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

function refuseForeignOriginOnStateChange(origin: string): MiddlewareHandler {
  return async (c, next) => {
    if (!safeMethods.has(c.req.method) && c.req.header("origin") !== origin) {
      return c.json({ error: "foreign origin" }, 403);
    }
    await next();
  };
}

const noStore: MiddlewareHandler = async (c, next) => {
  await next();
  c.res.headers.set("Cache-Control", "no-store");
};

function requireLogin({ auth, cookie }: AppOptions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const login = await auth.findLogin(getCookie(c, cookie.name));
    if (!login) return c.json({ error: "login required" }, 401);
    c.set("login", login);
    await next();
  };
}

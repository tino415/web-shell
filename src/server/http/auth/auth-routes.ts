import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import { AuthRefusal, type Auth, type NewLogin } from "./auth";
import { clearLoginCookie, setLoginCookie, type LoginCookie } from "./login-cookie";
import type { Login } from "./logins";

export interface AuthRoutesOptions {
  auth: Auth;
  cookie: LoginCookie;
  onLogout: (login: Login) => void;
}

export function authRoutes({ auth, cookie, onLogout }: AuthRoutesOptions): Hono {
  const routes = new Hono();
  const tokenOf = (c: Context) => getCookie(c, cookie.name);
  const logIn = (c: Context, { token }: NewLogin) => {
    setLoginCookie(c, cookie, token);
    return c.json({ loggedIn: true });
  };

  routes.onError((error, c) => {
    if (error instanceof AuthRefusal) return c.json({ error: error.message }, 403);
    if (error instanceof BadRequest) return c.json({ error: error.message }, 400);
    throw error;
  });

  routes.get("/state", async (c) => {
    const token = tokenOf(c);
    const login = await auth.findLogin(token);
    if (login && token) setLoginCookie(c, cookie, token);
    return c.json({ hasPasskeys: auth.hasPasskeys, loggedIn: login !== undefined });
  });

  routes.post("/enroll/options", async (c) => {
    const { code } = await jsonBody(c);
    return c.json(await auth.enrollOptions(stringField(code, "code")));
  });

  routes.post("/enroll/verify", async (c) => {
    const { challenge, response } = await jsonBody(c);
    return logIn(
      c,
      await auth.enrollVerify(stringField(challenge, "challenge"), objectField(response)),
    );
  });

  routes.post("/login/options", async (c) => c.json(await auth.loginOptions()));

  routes.post("/login/verify", async (c) => {
    const { challenge, response } = await jsonBody(c);
    return logIn(
      c,
      await auth.loginVerify(stringField(challenge, "challenge"), objectField(response)),
    );
  });

  routes.post("/logout", async (c) => {
    const login = await auth.logout(tokenOf(c));
    clearLoginCookie(c, cookie);
    if (login) onLogout(login);
    return c.json({ loggedIn: false });
  });

  return routes;
}

class BadRequest extends Error {}

async function jsonBody(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => undefined);
  if (typeof body !== "object" || body === null) {
    throw new BadRequest("the body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

function stringField(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024) {
    throw new BadRequest(`${name} is missing`);
  }
  return value;
}

function objectField(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) throw new BadRequest("response is missing");
  return value as Record<string, unknown>;
}

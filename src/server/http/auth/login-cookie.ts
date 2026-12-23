import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { parse } from "hono/utils/cookie";
import { loginLifetimeMs } from "./logins";

export interface LoginCookie {
  name: string;
  secure: boolean;
}

export function loginCookieFor(secure: boolean): LoginCookie {
  return { name: secure ? "__Host-web-shell-login" : "web-shell-login", secure };
}

export function loginTokenFrom(cookieHeader: string | undefined, cookie: LoginCookie) {
  if (!cookieHeader) return undefined;
  return parse(cookieHeader, cookie.name)[cookie.name];
}

export function setLoginCookie(c: Context, cookie: LoginCookie, token: string): void {
  setCookie(c, cookie.name, token, {
    ...cookieAttributes(cookie),
    maxAge: Math.floor(loginLifetimeMs / 1000),
  });
}

export function clearLoginCookie(c: Context, cookie: LoginCookie): void {
  deleteCookie(c, cookie.name, cookieAttributes(cookie));
}

function cookieAttributes(cookie: LoginCookie) {
  return { httpOnly: true, sameSite: "Strict", path: "/", secure: cookie.secure } as const;
}

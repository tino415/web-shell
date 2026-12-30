import { createAdaptorServer } from "@hono/node-server";
import { STATUS_CODES, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { userInfo } from "node:os";
import type { Duplex } from "node:stream";
import { websocketPath } from "../../shared/protocol";
import type { Completer } from "../completion/completer";
import { preparePrivateHome, type Config } from "../config";
import { tellOfLongCommands } from "../notifications/long-commands";
import { Notifications } from "../notifications/notifications";
import { subjectOf } from "../notifications/push-request";
import { HistoryFile, historyPath, type History } from "../session/history";
import { SavedCommands, savedCommandsPath } from "../session/saved-commands";
import { SessionManager } from "../session/session-manager";
import type { Target } from "../target/target";
import { createApp } from "./app";
import { KnownHosts } from "./known-hosts";
import { AttemptLimit, type AttemptBudget } from "./auth/attempt-limit";
import { Auth } from "./auth/auth";
import { webAuthnCeremony, type PasskeyCeremony } from "./auth/ceremony";
import { loginCookieFor, loginTokenFrom, type LoginCookie } from "./auth/login-cookie";
import { SocketHub } from "./socket/socket-hub";

export interface ServerOptions {
  config: Config;
  targets: Target[];
  completer: Completer;
  history?: History;
  webRoot: string;
  ceremony?: PasskeyCeremony;
  user?: string;
  now?: () => number;
  pingIntervalMs?: number;
  loginCheckIntervalMs?: number;
  completionTimeoutMs?: number;
  authAttempts?: AttemptBudget;
  fetch?: typeof fetch;
}

const authAttemptsPerAddress: AttemptBudget = { burst: 30, refillMs: 2000 };

export interface RunningServer {
  port: number;
  close(): Promise<void>;
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const { config } = options;
  const now = options.now ?? Date.now;
  const user = options.user ?? userInfo().username;
  await preparePrivateHome(config.home);

  const auth = await Auth.open({
    home: config.home,
    ceremony:
      options.ceremony ?? webAuthnCeremony({ origin: config.origin, id: config.relyingPartyId }),
    userName: user,
    now,
  });
  const sessions = new SessionManager({
    targets: options.targets,
    history: options.history ?? new HistoryFile(historyPath(config.home)),
    now,
  });
  const savedCommands = await SavedCommands.open(savedCommandsPath(config.home), now);
  const isLoginCurrent = (loginId: string) => auth.isLoginCurrent(loginId);
  const notifications = await Notifications.open({
    home: config.home,
    subject: subjectOf(config.origin),
    isLoginCurrent,
    fetch: options.fetch ?? fetch,
  });
  const hub = new SocketHub({
    sessions,
    savedCommands,
    notifications,
    completer: options.completer,
    user,
    isLoginCurrent,
    loginCheckIntervalMs: options.loginCheckIntervalMs,
    pingIntervalMs: options.pingIntervalMs,
    completionTimeoutMs: options.completionTimeoutMs,
  });
  const cookie = loginCookieFor(config.secureCookies);
  const knownHosts = new KnownHosts(config.origin);
  const stopTellingOfLongCommands = tellOfLongCommands({
    sessions,
    isOnScreen: (sessionId) => hub.isOnScreen(sessionId),
    tell: (notification, isStillWanted) =>
      notifications.tellEveryDevice(notification, isStillWanted),
  });
  const app = createApp({
    origin: config.origin,
    knownHosts,
    auth,
    authAttempts: new AttemptLimit(options.authAttempts ?? authAttemptsPerAddress, now),
    cookie,
    webRoot: options.webRoot,
    onLogout: ({ hash }) => {
      hub.closeLogin(hash);
      notifications.turnOff(hash).catch((error: unknown) => {
        console.error("web-shell: could not forget the device of a login:", messageOf(error));
      });
    },
  });

  const server = createAdaptorServer({ fetch: app.fetch }) as Server;
  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    acceptUpgrade({
      request,
      socket,
      head,
      origin: config.origin,
      knownHosts,
      auth,
      cookie,
      hub,
    }).catch((error: unknown) => {
      console.error("web-shell: upgrade failed:", messageOf(error));
      refuseUpgrade(socket, 500);
    });
  });
  await listen(server, config.listen.host, config.listen.port);
  const port = (server.address() as AddressInfo).port;
  knownHosts.listeningOn({ host: config.listen.host, port });

  return {
    port,
    async close() {
      stopTellingOfLongCommands();
      notifications.close();
      await hub.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      await sessions.shutdown();
    },
  };
}

interface Upgrade {
  request: IncomingMessage;
  socket: Duplex;
  head: Buffer;
  origin: string;
  knownHosts: KnownHosts;
  auth: Auth;
  cookie: LoginCookie;
  hub: SocketHub;
}

async function acceptUpgrade(upgrade: Upgrade) {
  const { request, socket, head, origin, knownHosts, auth, cookie, hub } = upgrade;
  socket.on("error", () => socket.destroy());
  if (!knownHosts.allows(request.headers.host)) return refuseUpgrade(socket, 403);
  if (pathOf(request.url) !== websocketPath) return refuseUpgrade(socket, 404);
  if (request.headers.origin !== origin) return refuseUpgrade(socket, 403);
  const login = await auth.findLogin(loginTokenFrom(request.headers.cookie, cookie));
  if (!login) return refuseUpgrade(socket, 401);
  hub.accept(request, socket, head, login.hash);
}

function refuseUpgrade(socket: Duplex, status: number): void {
  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pathOf(url: string | undefined): string {
  try {
    return new URL(url ?? "/", "http://localhost").pathname;
  } catch {
    return "";
  }
}

function listen(server: Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

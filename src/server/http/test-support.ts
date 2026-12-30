import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";
import { WebSocket } from "ws";
import { emptyCompletion } from "../../shared/completion";
import type { ServerMessage } from "../../shared/protocol";
import { websocketPath } from "../../shared/protocol";
import type { Completer } from "../completion/completer";
import type { Config } from "../config";
import { FakePushService } from "../notifications/test-support";
import { FakeTarget } from "../session/fake-target";
import type { PasskeyCeremony } from "./auth/ceremony";
import { issueEnrollCode } from "./auth/enroll-codes";
import { startServer, type RunningServer, type ServerOptions } from "./server";

export const testOrigin = "http://shell.test:7482";

export class Clock {
  time = 1_700_000_000_000;
  readonly now = () => this.time;

  advance(ms: number): void {
    this.time += ms;
  }
}

export class FakeCeremony implements PasskeyCeremony {
  async registrationOptions(request: Parameters<PasskeyCeremony["registrationOptions"]>[0]) {
    return {
      challenge: request.challenge,
      user: { id: request.userId, name: request.userName },
      excludeCredentials: request.exclude.map((passkey) => ({ id: passkey.id })),
    };
  }

  async verifyRegistration({ response, challenge }: { response: unknown; challenge: string }) {
    const signed = response as { id: string; challenge: string };
    if (signed.challenge !== challenge) return undefined;
    return {
      id: signed.id,
      publicKey: `key-of-${signed.id}`,
      counter: 0,
      transports: ["internal"],
    };
  }

  async authenticationOptions(request: Parameters<PasskeyCeremony["authenticationOptions"]>[0]) {
    return {
      challenge: request.challenge,
      allowCredentials: request.allow.map((passkey) => ({ id: passkey.id })),
    };
  }

  async verifyAuthentication(request: Parameters<PasskeyCeremony["verifyAuthentication"]>[0]) {
    const signed = request.response as { challenge: string; key: string };
    if (signed.challenge !== request.challenge || signed.key !== request.passkey.publicKey) {
      return undefined;
    }
    return { counter: request.passkey.counter + 1 };
  }
}

export class SlowCompleter implements Completer {
  answer: (cursor: number) => Promise<ReturnType<typeof emptyCompletion>> = async (cursor) =>
    emptyCompletion(cursor);

  complete(_target: unknown, _sessionId: string, request: { cursor: number }) {
    return this.answer(request.cursor);
  }
}

export interface TestServer {
  url: string;
  home: string;
  webRoot: string;
  clock: Clock;
  target: FakeTarget;
  completer: SlowCompleter;
  pushService: FakePushService;
  server: RunningServer;
  restart(): Promise<void>;
  close(): Promise<void>;
  post(path: string, body?: unknown, headers?: Record<string, string>): Promise<Response>;
  get(path: string, headers?: Record<string, string>): Promise<Response>;
  issueCode(): Promise<string>;
  enroll(code: string, credentialId?: string): Promise<Response>;
  enrolledLogin(credentialId?: string): Promise<string>;
  logIn(credentialId: string): Promise<Response>;
  connect(cookie: string): Promise<TestClient>;
}

export async function startTestServer(
  overrides: { config?: Partial<Config>; options?: Partial<ServerOptions> } = {},
): Promise<TestServer> {
  const home = join(await mkdtemp(join(tmpdir(), "web-shell-http-")), "home");
  const webRoot = await writeTestPage();
  const clock = new Clock();
  const target = new FakeTarget();
  const completer = new SlowCompleter();
  const pushService = new FakePushService();
  const start = () =>
    startServer({
      config: {
        home,
        listen: { host: "127.0.0.1", port: 0 },
        origin: testOrigin,
        relyingPartyId: "shell.test",
        secureCookies: false,
        ...overrides.config,
      },
      targets: [target],
      completer,
      webRoot,
      ceremony: new FakeCeremony(),
      user: "owner",
      now: clock.now,
      fetch: pushService.fetch,
      ...overrides.options,
    });

  const testServer: TestServer = {
    url: "",
    home,
    webRoot,
    clock,
    target,
    completer,
    pushService,
    server: await start(),
    async restart() {
      await testServer.server.close();
      testServer.server = await start();
      testServer.url = `http://127.0.0.1:${testServer.server.port}`;
    },
    close: () => testServer.server.close(),
    get: (path, headers = {}) => fetch(testServer.url + path, { headers }),
    post: (path, body = {}, headers = {}) =>
      fetch(testServer.url + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: testOrigin, ...headers },
        body: JSON.stringify(body),
      }),
    issueCode: () => issueEnrollCode(home, clock.time),
    async enroll(code, credentialId = "phone") {
      const options = await testServer.post("/api/auth/enroll/options", { code });
      if (options.status !== 200) return options;
      const { challenge } = (await options.json()) as { challenge: string };
      return testServer.post("/api/auth/enroll/verify", {
        challenge,
        response: { id: credentialId, challenge },
      });
    },
    async enrolledLogin(credentialId = "phone") {
      const response = await testServer.enroll(await testServer.issueCode(), credentialId);
      if (response.status !== 200) throw new Error(`enroll answered ${response.status}`);
      return cookieOf(response);
    },
    async logIn(credentialId) {
      const options = await testServer.post("/api/auth/login/options");
      const { challenge } = (await options.json()) as { challenge: string };
      return testServer.post("/api/auth/login/verify", {
        challenge,
        response: { id: credentialId, challenge, key: `key-of-${credentialId}` },
      });
    },
    connect: (cookie) =>
      TestClient.open(testServer.url.replace("http", "ws") + websocketPath, {
        Origin: testOrigin,
        Cookie: cookie,
      }),
  };
  testServer.url = `http://127.0.0.1:${testServer.server.port}`;
  return testServer;
}

export function cookieOf(response: Response): string {
  const setCookie = response.headers.getSetCookie()[0];
  if (!setCookie) throw new Error("no cookie was set");
  return setCookie.split(";")[0]!;
}

export class TestClient {
  readonly messages: ServerMessage[] = [];
  closeCode: number | undefined;

  private constructor(readonly socket: WebSocket) {
    socket.on("message", (data) => this.messages.push(JSON.parse(data.toString())));
    socket.on("close", (code) => (this.closeCode = code));
  }

  static open(
    url: string,
    headers: Record<string, string>,
    options: { autoPong?: boolean } = {},
  ): Promise<TestClient> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url, { headers, ...options });
      const client = new TestClient(socket);
      socket.once("open", () => resolve(client));
      socket.once("unexpected-response", (_request, response) =>
        reject(new Error(`upgrade refused with ${response.statusCode}`)),
      );
      socket.once("error", reject);
    });
  }

  send(message: unknown): void {
    this.socket.send(typeof message === "string" ? message : JSON.stringify(message));
  }

  waitFor<T extends ServerMessage["type"]>(
    type: T,
    matches: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    return vi.waitFor(() => {
      const found = this.ofType(type).find(matches);
      if (!found) throw new Error(`no ${type} message yet`);
      return found;
    });
  }

  ofType<T extends ServerMessage["type"]>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.messages.filter(
      (message): message is Extract<ServerMessage, { type: T }> => message.type === type,
    );
  }

  waitForClose(): Promise<number> {
    return vi.waitFor(() => {
      if (this.closeCode === undefined) throw new Error("still open");
      return this.closeCode;
    });
  }

  close(): void {
    this.socket.close();
  }
}

async function writeTestPage(): Promise<string> {
  const webRoot = await mkdtemp(join(tmpdir(), "web-shell-page-"));
  await mkdir(join(webRoot, "assets"));
  await writeFile(join(webRoot, "index.html"), "<!doctype html><title>web-shell</title>");
  await writeFile(join(webRoot, "assets", "index-AbC123xy.js"), "console.log('page')");
  await writeFile(join(webRoot, "sw.js"), "self.skipWaiting()");
  await writeFile(join(webRoot, "manifest.webmanifest"), "{}");
  return webRoot;
}

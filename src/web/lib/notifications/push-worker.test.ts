import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const script = readFileSync("src/web/public/push-worker.js", "utf8");

interface Page {
  url: string;
  focus: () => Promise<void>;
  postMessage: (message: unknown) => void;
}

const listeners = new Map<string, (event: unknown) => void>();
const showNotification = vi.fn(async () => undefined);
const openWindow = vi.fn(async () => undefined);
let pages: Page[];

beforeEach(() => {
  vi.clearAllMocks();
  pages = [];
  const self = {
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    },
    registration: { showNotification },
    clients: { matchAll: async () => pages, openWindow },
  };
  runInNewContext(script, { self, URL, encodeURIComponent });
});

async function dispatch(type: string, event: object): Promise<void> {
  let work: unknown;
  listeners.get(type)!({ ...event, waitUntil: (promise: unknown) => (work = promise) });
  await work;
}

async function tap(sessionId: string | null) {
  const close = vi.fn();
  await dispatch("notificationclick", { notification: { data: { sessionId }, close } });
  expect(close).toHaveBeenCalledOnce();
}

function pageAt(url: string): Page {
  const page = { url, focus: vi.fn(async () => undefined), postMessage: vi.fn() };
  pages.push(page);
  return page;
}

it("shows what the server sent", async () => {
  const sent = { title: "make release", body: "Done in 4m 12s", tag: "block", sessionId: "s1" };
  await dispatch("push", { data: { json: () => sent } });

  expect(showNotification.mock.calls).toEqual([
    [
      "make release",
      {
        body: "Done in 4m 12s",
        tag: "block",
        icon: "/icon-192.png",
        data: { sessionId: "s1" },
      },
    ],
  ]);
});

describe("a tap", () => {
  it("with the app open brings it forward and names the shell", async () => {
    const enroll = pageAt("https://shell.test/enroll");
    const app = pageAt("https://shell.test/?x");
    await tap("s1");

    expect(app.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "showShell", sessionId: "s1" });
    expect(app.focus).toHaveBeenCalledOnce();
    expect(enroll.focus).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("with the app closed opens it at the shell", async () => {
    pageAt("https://shell.test/enroll");
    await tap("s/1");
    expect(openWindow).toHaveBeenCalledExactlyOnceWith("/?shell=s%2F1");
  });

  it("on the first notification opens the app or brings it forward", async () => {
    await tap(null);
    expect(openWindow).toHaveBeenCalledExactlyOnceWith("/");

    const app = pageAt("https://shell.test/");
    await tap(null);
    expect(app.focus).toHaveBeenCalledOnce();
    expect(app.postMessage).not.toHaveBeenCalled();
  });
});

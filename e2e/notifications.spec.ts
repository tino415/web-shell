import type { BrowserContext, Locator, Page } from "@playwright/test";
import {
  chooseFromTheMenu,
  closeCurrentSession,
  closeSettings,
  composer,
  connectionStatus,
  expect,
  openSettings,
  output,
  runLine,
  screenshot,
  settings,
  startFreshSession,
  test,
} from "./support";

const browserThatShowsNotifications = "chromium";
test.use({ channel: browserThatShowsNotifications });

const nothingListensHere = "https://127.0.0.1:9/device";

test("A first notification that cannot be sent leaves them off", async ({ shell }) => {
  await controlledByServiceWorker(shell);
  await subscribeTo(shell, nothingListensHere);
  const setting = notificationsOf(await openSettings(shell));
  await expect(setting.getByRole("status")).toHaveText("Nothing is sent to this device");
  await showsAll(setting);
  await screenshot(shell, "notifications-off");

  await setting.getByRole("button", { name: "On" }).click();
  await expect(setting.getByRole("status")).toHaveText(
    "The first notification could not be sent, so this stays off. Try again later.",
  );
  await expect(setting.getByRole("button", { name: "Off", pressed: true })).toBeVisible();
  await closeSettings(shell);
});

test("On stays on over a reload, and Off ends it", async ({ shell }) => {
  await theServerAccepts(shell);
  await controlledByServiceWorker(shell);
  await subscribeTo(shell, nothingListensHere);
  const says = "Sent when a command of 30 seconds or more ends and its shell is on no screen";

  let setting = notificationsOf(await openSettings(shell));
  await setting.getByRole("button", { name: "On" }).click();
  await expect(setting.getByRole("status")).toHaveText(says);
  await showsAll(setting);
  await screenshot(shell, "notifications-on");

  await shell.reload();
  setting = notificationsOf(await openSettings(shell));
  await expect(setting.getByRole("status")).toHaveText(says);
  await setting.getByRole("button", { name: "Off" }).click();
  await expect(setting.getByRole("status")).toHaveText("Nothing is sent to this device");
  await closeSettings(shell);
});

test("A browser that blocks them says where to allow them", async ({ shell }) => {
  await controlledByServiceWorker(shell);
  await shell.context().clearPermissions();
  const setting = notificationsOf(await openSettings(shell));
  await setting.getByRole("button", { name: "On" }).click();
  await expect(setting.getByRole("status")).toHaveText(
    "This browser blocks notifications from web-shell. Allow them in its site settings, then tap On.",
  );
  await showsAll(setting);
  await screenshot(shell, "notifications-blocked");
  await closeSettings(shell);
});

test("A message of the push service is shown until its shell is looked at", async ({ shell }) => {
  await controlledByServiceWorker(shell);
  const lookedAt = await sessionOnScreen(shell);
  await deliver(shell, {
    title: "make release",
    body: "Done in 4m 12s\n~/src/app on dev",
    tag: "one",
    sessionId: lookedAt,
  });
  await deliver(shell, {
    title: "make test",
    body: "Exit 1 after 48s\n~ on dev",
    tag: "two",
    sessionId: "another",
  });
  await expect
    .poll(() => shownNotifications(shell))
    .toEqual([
      { title: "make release", body: "Done in 4m 12s\n~/src/app on dev", sessionId: lookedAt },
      { title: "make test", body: "Exit 1 after 48s\n~ on dev", sessionId: "another" },
    ]);

  await shell.reload();
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect
    .poll(async () => (await shownNotifications(shell)).map(({ title }) => title))
    .toEqual(["make test"]);
});

test("The server hears which shell is on screen, also with Files or the settings over it", async ({
  shell,
}) => {
  const watched: (string | null)[] = [];
  shell.on("websocket", (socket) => {
    socket.on("framesent", ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === "watchSession") watched.push(message.sessionId);
    });
  });
  await shell.reload();
  await expect(composer(shell)).toBeVisible();
  const id = await sessionOnScreen(shell);
  await expect.poll(() => watched.at(-1)).toBe(id);
  const heardBefore = watched.length;

  await shell.getByRole("button", { name: "Files" }).first().click();
  await shell.getByRole("button", { name: "Close files" }).click();
  await openSettings(shell);
  await closeSettings(shell);
  await setVisibility(shell, "hidden");
  await expect.poll(() => watched.at(-1)).toBe(null);
  await setVisibility(shell, "visible");
  await expect.poll(() => watched.at(-1)).toBe(id);
  await chooseFromTheMenu(shell, "Show messages");
  await expect.poll(() => watched.at(-1)).toBe(null);
  expect(watched.slice(heardBefore)).toEqual([null, id, null]);
});

test("A tapped notification opens its shell", async ({ shell }) => {
  await controlledByServiceWorker(shell);
  await expect(output(await runLine(shell, "echo the tapped one"))).toHaveText("the tapped one");
  const tapped = await sessionOnScreen(shell);
  await startFreshSession(shell);
  const other = await sessionOnScreen(shell);
  expect(other).not.toBe(tapped);
  const tappedOne = shell.getByRole("article", { name: "echo the tapped one" });

  await openSettings(shell);
  await tapWithTheAppOpen(shell.context(), tapped);
  await expect(settings(shell)).toBeHidden();
  await expect(tappedOne).toBeVisible();

  await closeCurrentSession(shell);
  await closeSettings(shell);
});

test("A tap while the page still asks for the login opens its shell too", async ({ shell }) => {
  await controlledByServiceWorker(shell);
  await expect(output(await runLine(shell, "echo the tapped one"))).toHaveText("the tapped one");
  const tapped = await sessionOnScreen(shell);
  await startFreshSession(shell);

  let letTheLoginPass = () => {};
  const loginPasses = new Promise<void>((resolve) => (letTheLoginPass = resolve));
  await shell.route("**/api/auth/state", async (route) => {
    await loginPasses;
    await route.continue();
  });
  const isAsked = shell.waitForRequest("**/api/auth/state");
  await shell.reload();
  await isAsked;
  await tapWithTheAppOpen(shell.context(), tapped);
  letTheLoginPass();
  await expect(shell.getByRole("article", { name: "echo the tapped one" })).toBeVisible();
  await closeCurrentSession(shell);
  await closeSettings(shell);
});

test("A tap for a closed shell says so while a program has the keys", async ({ shell }) => {
  await controlledByServiceWorker(shell);
  const cat = await runLine(shell, "cat");
  await output(cat).click();
  await expect(shell.getByRole("toolbar", { name: "Keys" })).toBeVisible();
  await tapWithTheAppOpen(shell.context(), "a closed one");
  await expect(shell.getByText("That shell is closed.")).toBeVisible();
});

test("A tap with the app closed opens the shell in place of the last one", async ({ shell }) => {
  await expect(output(await runLine(shell, "echo the tapped one"))).toHaveText("the tapped one");
  const tapped = await sessionOnScreen(shell);
  await startFreshSession(shell);
  const last = await sessionOnScreen(shell);

  await shell.goto(`/?shell=${tapped}`);
  await expect(shell.getByRole("article", { name: "echo the tapped one" })).toBeVisible();
  expect(new URL(shell.url()).search).toBe("");
  expect(await sessionOnScreen(shell)).toBe(tapped);
  await closeCurrentSession(shell);

  await shell.evaluate((id) => localStorage.setItem("web-shell.session", id), last);
  await shell.goto(`/?shell=${tapped}`);
  await expect(shell.getByText("That shell is closed.")).toBeVisible();
  await expect(composer(shell)).toBeVisible();
  expect(await sessionOnScreen(shell)).toBe(last);
});

function notificationsOf(drawer: Locator): Locator {
  return drawer.getByRole("group", { name: "Notifications" });
}

async function showsAll(setting: Locator): Promise<void> {
  await setting.scrollIntoViewIfNeeded();
}

async function controlledByServiceWorker(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(connectionStatus(page)).toHaveText("Connected");
}

async function subscribeTo(page: Page, endpoint: string): Promise<void> {
  const stub = (address: string) => {
    const bytes = (length: number) => new Uint8Array(length).fill(4).buffer;
    let current: object | null = null;
    PushManager.prototype.getSubscription = async () => current as PushSubscription | null;
    PushManager.prototype.subscribe = async (options) => {
      const key = String(options!.applicationServerKey);
      const base64 = key.replaceAll("-", "+").replaceAll("_", "/");
      current = {
        endpoint: address,
        options: {
          applicationServerKey: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer,
        },
        getKey: (name: string) => (name === "auth" ? bytes(16) : bytes(65)),
        unsubscribe: async () => {
          current = null;
          return true;
        },
      };
      return current as PushSubscription;
    };
  };
  await page.addInitScript(stub, endpoint);
  await page.evaluate(stub, endpoint);
}

async function theServerAccepts(page: Page): Promise<void> {
  await page.routeWebSocket(/\/ws$/, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((data) => {
      const { type, requestId } = JSON.parse(String(data));
      if (type === "turnOnNotifications") socket.send(JSON.stringify({ type: "ok", requestId }));
      else server.send(data);
    });
  });
}

async function sessionOnScreen(page: Page): Promise<string> {
  const id = await page.evaluate(() => localStorage.getItem("web-shell.session"));
  if (id === null) throw new Error("no shell is on screen");
  return id;
}

async function deliver(page: Page, notification: object): Promise<void> {
  const devtools = await page.context().newCDPSession(page);
  const registered = new Promise<string>((resolve) => {
    devtools.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const [registration] = registrations.filter(({ isDeleted }) => !isDeleted);
      if (registration) resolve(registration.registrationId);
    });
  });
  await devtools.send("ServiceWorker.enable");
  await devtools.send("ServiceWorker.deliverPushMessage", {
    origin: new URL(page.url()).origin,
    registrationId: await registered,
    data: JSON.stringify(notification),
  });
  await devtools.detach();
}

function shownNotifications(page: Page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const shown = await registration!.getNotifications();
    return shown.map(({ title, body, data }) => ({ title, body, sessionId: data.sessionId }));
  });
}

async function tapWithTheAppOpen(context: BrowserContext, sessionId: string): Promise<void> {
  const [worker] = context.serviceWorkers();
  await worker!.evaluate(async (id) => {
    const { clients } = globalThis as unknown as {
      clients: { matchAll(): Promise<{ postMessage(message: unknown): void }[]> };
    };
    for (const page of await clients.matchAll()) {
      page.postMessage({ type: "showShell", sessionId: id });
    }
  }, sessionId);
}

async function setVisibility(page: Page, state: DocumentVisibilityState): Promise<void> {
  await page.evaluate((visibility) => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => visibility,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

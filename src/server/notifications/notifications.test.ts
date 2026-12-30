import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Notifications } from "./notifications";
import { signingKeyPath } from "./signing-key";
import { subscriptionsPath } from "./subscriptions";
import { FakeDevice, FakePushService } from "./test-support";

const commandEnded = {
  title: "make release",
  body: "Done in 4m 12s\n~/src/app on dev",
  tag: "block",
  sessionId: "shell",
};

let home: string;
let service: FakePushService;
let endedLogins: Set<string>;
let phone: FakeDevice;
let tablet: FakeDevice;
let notifications: Notifications;
let warnings: string[];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  home = await mkdtemp(join(tmpdir(), "web-shell-notifications-"));
  service = new FakePushService();
  endedLogins = new Set();
  phone = new FakeDevice("phone");
  tablet = new FakeDevice("tablet");
  warnings = [];
  vi.spyOn(console, "warn").mockImplementation((line: string) => void warnings.push(line));
  notifications = await open();
});

afterEach(() => {
  notifications.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function open(): Promise<Notifications> {
  return Notifications.open({
    home,
    subject: "https://shell.test",
    fetch: service.fetch,
    isLoginCurrent: (loginId) => !endedLogins.has(loginId),
  });
}

async function keptEndpoints(): Promise<string[]> {
  const devices = JSON.parse(await readFile(subscriptionsPath(home), "utf8"));
  return devices.map((device: { subscription: { endpoint: string } }) => {
    return device.subscription.endpoint;
  });
}

async function modeOf(path: string): Promise<string> {
  return ((await stat(path)).mode & 0o777).toString(8);
}

async function secondTriesArePast(): Promise<void> {
  await vi.advanceTimersByTimeAsync(10_000);
}

test("nothing is made or called before a device asks", async () => {
  await notifications.tellEveryDevice(commandEnded);

  expect(await readdir(home)).toEqual([]);
  expect(service.posts).toEqual([]);
});

describe("turning on", () => {
  test("sends a first notification and keeps the device", async () => {
    await notifications.turnOn("phone-login", phone.subscription, true);

    expect(service.posts.map((post) => phone.read(post))).toEqual([
      {
        title: "Notifications are on",
        body: "This device hears when a command of 30 seconds or more ends",
        tag: "notifications-are-on",
        sessionId: null,
      },
    ]);
    expect(await keptEndpoints()).toEqual([phone.subscription.endpoint]);
  });

  test("keeps both files for the owner alone", async () => {
    await notifications.turnOn("phone-login", phone.subscription, true);

    expect(await modeOf(signingKeyPath(home))).toBe("600");
    expect(await modeOf(subscriptionsPath(home))).toBe("600");
  });

  test("again on a new connection says nothing", async () => {
    await notifications.turnOn("phone-login", phone.subscription, false);

    expect(service.posts).toEqual([]);
    expect(await keptEndpoints()).toEqual([phone.subscription.endpoint]);
  });

  test.each([410, 500])(
    "is refused and keeps nothing when the first notification answers %d",
    async (status) => {
      await notifications.turnOn("phone-login", phone.subscription, false);
      service.answerWith(status);

      await expect(notifications.turnOn("phone-login", phone.subscription, true)).rejects.toThrow(
        "The first notification could not be sent, so this stays off. Try again later.",
      );
      expect(await keptEndpoints()).toEqual([]);
      expect(warnings).toEqual([
        `web-shell: notifications through push.test: could not send the first notification: answered ${status}`,
      ]);
    },
  );

  test("keeps nothing for a login that ended meanwhile", async () => {
    service.answer = () => {
      endedLogins.add("phone-login");
      return new Response(null, { status: 201 });
    };
    await notifications.turnOn("phone-login", phone.subscription, true);

    expect(await readdir(home)).toEqual(["push-key.json"]);
  });

  test("a login has one device, and a device one login", async () => {
    await notifications.turnOn("one", phone.subscription, false);
    await notifications.turnOn("one", tablet.subscription, false);
    expect(await keptEndpoints()).toEqual([tablet.subscription.endpoint]);

    await notifications.turnOn("two", tablet.subscription, false);
    await notifications.tellEveryDevice(commandEnded);
    expect(service.posts).toHaveLength(1);
  });
});

test("an Off while the first notification is on its way keeps nothing", async () => {
  let answer = () => {};
  service.answer = () =>
    new Promise((resolve) => (answer = () => resolve(new Response(null, { status: 201 }))));
  const turningOn = notifications.turnOn("phone-login", phone.subscription, true);
  await vi.waitFor(() => expect(service.posts).toHaveLength(1));
  const turningOff = notifications.turnOff("phone-login");
  answer();
  await Promise.all([turningOn, turningOff]);

  expect(await keptEndpoints()).toEqual([]);
});

describe("the key", () => {
  test("is the same for two devices that ask at once and for the next server", async () => {
    const [one, other] = await Promise.all([notifications.key(), notifications.key()]);
    const next = await open();

    expect(other).toBe(one);
    expect(await next.key()).toBe(one);
    expect(Buffer.from(one, "base64url")).toHaveLength(65);
  });

  test("is asked for again after a failure", async () => {
    await rm(home, { recursive: true });
    await writeFile(home, "a file in place of the folder");
    await expect(notifications.key()).rejects.toThrow();

    await rm(home);
    await mkdir(home);
    expect(await notifications.key()).toEqual(expect.any(String));
  });
});

describe("telling every device", () => {
  beforeEach(async () => {
    await notifications.turnOn("phone-login", phone.subscription, false);
    await notifications.turnOn("tablet-login", tablet.subscription, false);
  });

  test("reaches each of them, also after a restart", async () => {
    notifications.close();
    notifications = await open();
    await notifications.tellEveryDevice(commandEnded);

    for (const device of [phone, tablet]) {
      expect(service.postsTo(device).map((post) => device.read(post))).toEqual([commandEnded]);
    }
  });

  test.each([403, 404, 410])("forgets a device the push service answers %d for", async (status) => {
    service.answerWith(status);
    await notifications.tellEveryDevice(commandEnded);
    await secondTriesArePast();

    expect(await keptEndpoints()).toEqual([]);
    expect(service.posts).toHaveLength(2);
    expect(warnings).toContain(
      `web-shell: notifications through push.test: forgot the device: answered ${status}`,
    );
  });

  test("tries once more after a failure and keeps the device", async () => {
    service.answerWith(500);
    await notifications.tellEveryDevice(commandEnded);
    await secondTriesArePast();

    expect(service.postsTo(phone)).toHaveLength(2);
    expect(service.postsTo(tablet)).toHaveLength(2);
    expect(await keptEndpoints()).toHaveLength(2);
    expect(warnings).toEqual(
      Array(2).fill(
        "web-shell: notifications through push.test: could not send a notification: answered 500",
      ),
    );
  });

  test("says nothing of a failure the second try makes good", async () => {
    service.answerWith(500);
    await notifications.tellEveryDevice(commandEnded);
    service.answerWith(201);
    await secondTriesArePast();

    expect(service.posts).toHaveLength(4);
    expect(warnings).toEqual([]);
  });

  test("makes no second try once it is no longer wanted", async () => {
    let wanted = true;
    service.answerWith(500);
    await notifications.tellEveryDevice(commandEnded, () => wanted);
    wanted = false;
    await secondTriesArePast();

    expect(service.posts).toHaveLength(2);
  });

  test("makes no second try once closed", async () => {
    service.answerWith(500);
    await notifications.tellEveryDevice(commandEnded);
    notifications.close();
    await secondTriesArePast();

    expect(service.posts).toHaveLength(2);
  });

  test("makes no second try for a device turned off meanwhile", async () => {
    service.answerWith(500);
    await notifications.tellEveryDevice(commandEnded);
    await notifications.turnOff("phone-login");
    await secondTriesArePast();

    expect(service.postsTo(phone)).toHaveLength(1);
    expect(service.postsTo(tablet)).toHaveLength(2);
  });

  test("forgets a login that ended without calling the push service", async () => {
    endedLogins.add("phone-login");
    await notifications.tellEveryDevice(commandEnded);

    expect(service.postsTo(phone)).toEqual([]);
    expect(await keptEndpoints()).toEqual([tablet.subscription.endpoint]);
  });

  test("writes neither the address of a device nor the command to the log", async () => {
    service.answerWith(500);
    await notifications.tellEveryDevice(commandEnded);
    await secondTriesArePast();

    expect(warnings.join("\n")).not.toMatch(/phone|tablet|make release/);
  });
});

test("turning off forgets the device of that login alone", async () => {
  await notifications.turnOn("phone-login", phone.subscription, false);
  await notifications.turnOn("tablet-login", tablet.subscription, false);
  await notifications.turnOff("phone-login");

  expect(await keptEndpoints()).toEqual([tablet.subscription.endpoint]);
});

test("damaged files stop neither the server nor a device that turns on again", async () => {
  await writeFile(subscriptionsPath(home), "");
  await writeFile(signingKeyPath(home), "{");
  notifications = await open();
  await notifications.turnOn("phone-login", phone.subscription, true);

  expect(await keptEndpoints()).toEqual([phone.subscription.endpoint]);
  expect(warnings).toEqual([
    "web-shell: push-subscriptions.json is damaged and starts anew",
    "web-shell: push-key.json is damaged and starts anew",
  ]);
});

test("a stored device that cannot be read is left out", async () => {
  await notifications.turnOn("phone-login", phone.subscription, false);
  const devices = JSON.parse(await readFile(subscriptionsPath(home), "utf8"));
  const broken = [
    null,
    {},
    { loginId: "one", subscription: { endpoint: "https://push.test/one" } },
    {
      loginId: "two",
      subscription: { endpoint: "no address", keys: phone.subscription.keys },
    },
  ];
  await writeFile(subscriptionsPath(home), JSON.stringify([...broken, ...devices]));
  notifications = await open();
  await notifications.tellEveryDevice(commandEnded);

  expect(service.posts).toHaveLength(1);
});

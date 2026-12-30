import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RequestFailed,
  RequestRefused,
  type AnswerTo,
  type Request,
} from "../connection/connection";
import {
  DeviceNotifications,
  notificationTexts,
  type NotificationState,
} from "./device-notifications.svelte";
import { FakePush } from "./fake-push";
import { recallNotificationChoice } from "./notification-choice";

class FakeServer {
  readonly asked: { message: Request; timeoutMs: number | undefined }[] = [];
  key = "key";
  whenAsked: (message: Request) => void | Promise<void> = () => undefined;

  async request<M extends Request>(message: M, timeoutMs?: number): Promise<AnswerTo[M["type"]]> {
    this.asked.push({ message, timeoutMs });
    await this.whenAsked(message);
    const requestId = "r";
    const answer =
      message.type === "notificationKey"
        ? { type: "notificationKey", requestId, key: this.key }
        : { type: "ok", requestId };
    return answer as AnswerTo[M["type"]];
  }

  get types(): string[] {
    return this.asked.map(({ message }) => message.type);
  }

  fail(type: Request["type"], error: Error): void {
    this.whenAsked = (message) => {
      if (message.type === type) throw error;
    };
  }
}

let server: FakeServer;
let push: FakePush;
let notifications: DeviceNotifications;

beforeEach(() => {
  localStorage.clear();
  server = new FakeServer();
  push = new FakePush();
  notifications = new DeviceNotifications(server, push);
});

async function turnedOn(): Promise<void> {
  await notifications.turnOn();
  expect(notifications.state).toBe("on");
  server.asked.length = 0;
}

function afterAReload(): DeviceNotifications {
  return (notifications = new DeviceNotifications(server, push));
}

it("says every state in the words of the setting", () => {
  expect(notificationTexts).toEqual({
    off: "Nothing is sent to this device",
    turningOn: "Turning on…",
    on: "Sent when a command of 30 seconds or more ends and its shell is on no screen",
    unanswered: "Notifications need your permission. Tap On to be asked again.",
    blocked:
      "This browser blocks notifications from web-shell. Allow them in its site settings, then tap On.",
    unsupported: "This browser cannot receive notifications.",
    unreachable: "The server cannot be reached. Try again once it is.",
    failed: "The first notification could not be sent, so this stays off. Try again later.",
  });
});

describe("turning on", () => {
  it("asks for permission and the key, subscribes and has the first notification sent", async () => {
    const turningOn = notifications.turnOn();
    expect(notifications.state).toBe("turningOn");
    await turningOn;

    expect(notifications.state).toBe("on");
    expect(notifications.failure).toBeUndefined();
    expect(push.current?.key).toBe("key");
    expect(server.asked).toEqual([
      { message: { type: "notificationKey" }, timeoutMs: undefined },
      {
        message: {
          type: "turnOnNotifications",
          subscription: push.current?.device,
          sayHello: true,
        },
        timeoutMs: 20_000,
      },
    ]);
    expect(afterAReload().state).toBe("on");
  });

  it.each<[string, NotificationState, () => void]>([
    ["the question is closed without an answer", "unanswered", () => (push.answer = "default")],
    ["the browser blocks them", "blocked", () => (push.answer = "denied")],
    ["the browser has no push", "unsupported", () => (push.isSupported = false)],
    ["no service worker is registered", "unsupported", () => (push.workerIsRegistered = false)],
    ["the browser refuses to subscribe", "failed", () => (push.refusesToSubscribe = true)],
    [
      "the first notification is refused",
      "failed",
      () => server.fail("turnOnNotifications", new RequestRefused("no")),
    ],
    [
      "the server is not there for the key",
      "unreachable",
      () => server.fail("notificationKey", new RequestFailed("not connected")),
    ],
    [
      "the server does not answer in time",
      "unreachable",
      () => server.fail("turnOnNotifications", new RequestFailed("not in time")),
    ],
  ])("stays off when %s", async (_what, state, arrange) => {
    arrange();
    await notifications.turnOn();

    expect(notifications.state).toBe(state);
    expect(notifications.failure).toBe(notificationTexts[state]);
    expect(push.current).toBeUndefined();
    expect(recallNotificationChoice()).toBe("off");
  });

  it("gives up a subscription made for another key first", async () => {
    await push.subscribe("the key before");
    await notifications.turnOn();
    expect(push.current?.key).toBe("key");
  });

  it("does nothing when it is on or under way", async () => {
    await Promise.all([notifications.turnOn(), notifications.turnOn()]);
    await notifications.turnOn();
    expect(server.types).toEqual(["notificationKey", "turnOnNotifications"]);
  });

  it("ends off when Off is tapped meanwhile", async () => {
    server.whenAsked = async ({ type }) => {
      if (type === "turnOnNotifications") void notifications.turnOff();
    };
    await notifications.turnOn();
    await vi.waitFor(() => expect(server.types.at(-1)).toBe("turnOffNotifications"));

    expect(notifications.state).toBe("off");
    expect(push.current).toBeUndefined();
    expect(recallNotificationChoice()).toBe("off");
  });

  it("asks the server nothing when Off is tapped while the browser asks", async () => {
    const turningOn = notifications.turnOn();
    await notifications.turnOff();
    await turningOn;
    expect(notifications.state).toBe("off");
    expect(server.types).toEqual(["turnOffNotifications"]);
  });
});

describe("turning off", () => {
  it("gives up the subscription, then tells the server", async () => {
    await turnedOn();
    let subscriptionThen: unknown = "not asked";
    server.whenAsked = () => void (subscriptionThen = push.current);
    await notifications.turnOff();

    expect(notifications.state).toBe("off");
    expect(server.types).toEqual(["turnOffNotifications"]);
    expect(subscriptionThen).toBeUndefined();
    expect(afterAReload().state).toBe("off");
  });

  it("is told to the server on the next connection when it was not reached", async () => {
    await turnedOn();
    server.fail("turnOffNotifications", new RequestFailed("not connected"));
    await notifications.turnOff();
    server.whenAsked = () => undefined;
    server.asked.length = 0;

    await afterAReload().keepOn();
    expect(server.types).toEqual(["turnOffNotifications"]);
    await notifications.keepOn();
    expect(server.types).toEqual(["turnOffNotifications"]);
  });

  it("works without the server", async () => {
    await turnedOn();
    server.fail("turnOffNotifications", new RequestFailed("not connected"));
    await notifications.turnOff();

    expect(notifications.state).toBe("off");
    expect(notifications.failure).toBeUndefined();
    expect(push.current).toBeUndefined();
  });
});

describe("a new connection", () => {
  it("hands the same subscription over again without a word", async () => {
    await turnedOn();
    const subscription = push.current!.device;
    await notifications.keepOn();

    expect(server.asked.map(({ message }) => message)).toEqual([
      { type: "notificationKey" },
      { type: "turnOnNotifications", subscription, sayHello: false },
    ]);
  });

  it.each<[string, () => unknown]>([
    ["the browser lost it", () => (push.current = undefined)],
    ["the server has another key", () => (server.key = "a new key")],
  ])("hands a new subscription over when %s", async (_what, arrange) => {
    await turnedOn();
    const before = push.current!.device;
    arrange();
    await notifications.keepOn();

    expect(push.current?.key).toBe(server.key);
    expect(push.current?.device).not.toEqual(before);
    expect(server.asked.at(-1)!.message).toMatchObject({ subscription: push.current?.device });
  });

  it("takes back an On that a reload cut off", async () => {
    let reachedTheServer = () => {};
    const reached = new Promise<void>((resolve) => (reachedTheServer = resolve));
    server.whenAsked = ({ type }) => {
      if (type !== "turnOnNotifications") return;
      reachedTheServer();
      return new Promise(() => {});
    };
    void notifications.turnOn();
    await reached;
    server.asked.length = 0;

    await afterAReload().keepOn();
    expect(notifications.state).toBe("off");
    expect(push.current).toBeUndefined();
    expect(server.types).toEqual(["turnOffNotifications"]);
  });

  it("asks nothing while the choice is Off", async () => {
    await notifications.keepOn();
    expect(server.asked).toEqual([]);
  });

  it("follows an Off chosen in another tab", async () => {
    await turnedOn();
    localStorage.clear();
    await notifications.keepOn();
    expect(notifications.state).toBe("off");
    expect(server.asked).toEqual([]);
  });

  it.each<NotificationPermission>(["denied", "default"])(
    "turns them off when the permission is %s by now",
    async (permission) => {
      await turnedOn();
      push.permission = permission;
      await notifications.keepOn();

      expect(notifications.state).toBe("blocked");
      expect(push.current).toBeUndefined();
      expect(server.types).toEqual(["turnOffNotifications"]);
      expect(recallNotificationChoice()).toBe("off");
    },
  );

  it.each<[string, () => void]>([
    [
      "the browser refuses",
      () => {
        push.current = undefined;
        push.refusesToSubscribe = true;
      },
    ],
    ["the server refuses", () => server.fail("turnOnNotifications", new RequestRefused("no"))],
  ])("shows them off when %s, and tries again on the next one", async (_who, arrange) => {
    await turnedOn();
    arrange();
    await notifications.keepOn();
    expect(notifications.state).toBe("off");

    push.refusesToSubscribe = false;
    server.whenAsked = () => undefined;
    await notifications.keepOn();
    expect(notifications.state).toBe("on");
    expect(server.types.at(-1)).toBe("turnOnNotifications");
  });

  it("leaves them on when it is lost, for the next one", async () => {
    await turnedOn();
    server.fail("turnOnNotifications", new RequestFailed("not connected"));
    await notifications.keepOn();
    expect(notifications.state).toBe("on");
    expect(recallNotificationChoice()).toBe("on");
  });
});

describe("another tab", () => {
  let otherTab: DeviceNotifications;
  let stopFollowing: () => void;

  beforeEach(() => {
    otherTab = new DeviceNotifications(server, push);
    stopFollowing = otherTab.followOtherTabs();
  });

  afterEach(() => stopFollowing());

  function hearsOfTheChoice(): void {
    const key = "web-shell.notifications";
    dispatchEvent(new StorageEvent("storage", { key, newValue: localStorage.getItem(key) }));
  }

  it("follows an On, and an On there does nothing then", async () => {
    await turnedOn();
    hearsOfTheChoice();
    expect(otherTab.state).toBe("on");
    await otherTab.turnOn();
    expect(server.asked).toEqual([]);
  });

  it("follows an Off", async () => {
    await turnedOn();
    hearsOfTheChoice();
    await notifications.turnOff();
    hearsOfTheChoice();
    expect(otherTab.state).toBe("off");
  });
});

describe("the notifications that are shown", () => {
  it("leave for the shell that is looked at alone", async () => {
    push.shown = ["s1", "s2", "s1", null];
    await notifications.clearShell("s1");
    expect(push.shown).toEqual(["s2", null]);
  });

  it("all leave at the logout, with the subscription and the choice", async () => {
    await turnedOn();
    push.shown = ["s1", null];
    await notifications.forget();

    expect(push.shown).toEqual([]);
    expect(push.current).toBeUndefined();
    expect(server.asked).toEqual([]);
    expect(afterAReload().state).toBe("off");
  });

  it("are asked for on no browser without push", async () => {
    push.isSupported = false;
    push.shown = ["s1"];
    await notifications.clearShell("s1");
    await notifications.forget();
    expect(push.shown).toEqual(["s1"]);
  });
});

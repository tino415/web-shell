import { beforeEach, describe, expect, test, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { sendPush, subjectOf, type PushOptions } from "./push-request";
import { FakeDevice, FakePushService, signedClaims } from "./test-support";

const signingKey = generateVAPIDKeys();
const notification = {
  title: "make release",
  body: "Done in 4m 12s\n~/src/app on dev",
  tag: "block",
  sessionId: "shell",
};

let service: FakePushService;
let device: FakeDevice;

beforeEach(() => {
  service = new FakePushService();
  device = new FakeDevice("phone");
});

function send(options: Partial<PushOptions> = {}) {
  return sendPush(device.subscription, notification, signingKey, {
    subject: "https://shell.test",
    fetch: service.fetch,
    ...options,
  });
}

test("the device alone can read what is sent", async () => {
  expect(await send()).toEqual({ kind: "sent" });

  const [post] = service.posts;
  expect(post!.endpoint).toBe(device.subscription.endpoint);
  expect(Buffer.from(post!.init.body as Uint8Array).toString("latin1")).not.toContain("release");
  expect(device.read(post!)).toEqual(notification);
  expect(() => new FakeDevice("other").read(post!)).toThrow();
});

test("the request is signed for the push service with the server's key", async () => {
  await send();

  expect(signedClaims(service.posts[0]!, signingKey.publicKey)).toMatchObject({
    aud: "https://push.test",
    sub: "https://shell.test",
  });
});

test("the push service keeps the message for a day and wakes the device", async () => {
  await send();

  expect(service.posts[0]!.init).toMatchObject({
    method: "POST",
    redirect: "manual",
    headers: { TTL: "86400", Urgency: "high", "Content-Encoding": "aes128gcm" },
  });
});

describe("the outcome", () => {
  test.each([200, 201, 204])("is sent on %d", async (status) => {
    service.answerWith(status);
    expect(await send()).toEqual({ kind: "sent" });
  });

  test.each([403, 404, 410])("is gone on %d", async (status) => {
    service.answerWith(status);
    expect(await send()).toEqual({ kind: "gone", why: `answered ${status}` });
  });

  test.each([302, 400, 413, 429, 500])("is failed on %d", async (status) => {
    service.answerWith(status);
    expect(await send()).toEqual({ kind: "failed", why: `answered ${status}` });
  });

  test("is failed when the push service does not answer in time", async () => {
    const neverAnswers = vi.fn<typeof fetch>(
      (_endpoint, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason));
        }),
    );

    expect(await send({ fetch: neverAnswers, timeoutMs: 10 })).toEqual({
      kind: "failed",
      why: "TimeoutError",
    });
  });

  test("names the code of an error and never the address of the device", async () => {
    service.answer = () => {
      throw new TypeError(`cannot reach ${device.subscription.endpoint}`, {
        cause: Object.assign(new Error(), { code: "ECONNREFUSED" }),
      });
    };
    expect(await send()).toEqual({ kind: "failed", why: "ECONNREFUSED" });

    service.answer = () => {
      throw new TypeError(`cannot reach ${device.subscription.endpoint}`);
    };
    expect(await send()).toEqual({ kind: "failed", why: "TypeError" });
  });
});

test("the server names itself by its address, and by a mail address when it has no https one", () => {
  expect(subjectOf("https://shell.test")).toBe("https://shell.test");
  expect(subjectOf("http://localhost:7482")).toBe("mailto:web-shell@localhost");
});

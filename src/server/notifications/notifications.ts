import type { DeviceSubscription } from "../../shared/protocol";
import type { ShellNotification } from "../../shared/shell-notification";
import { SerialQueue } from "../http/auth/private-file";
import { Refusal } from "../session/refusal";
import { sendPush, type PushOptions, type PushOutcome } from "./push-request";
import { SigningKeyFile, signingKeyPath } from "./signing-key";
import { Subscriptions, subscriptionsPath, type Device } from "./subscriptions";

export interface NotificationsOptions extends PushOptions {
  home: string;
  isLoginCurrent: (loginId: string) => boolean;
}

const secondTryAfterMs = 10_000;

const firstNotification: ShellNotification = {
  title: "Notifications are on",
  body: "This device hears when a command of 30 seconds or more ends",
  tag: "notifications-are-on",
  sessionId: null,
};

const firstNotificationFailed =
  "The first notification could not be sent, so this stays off. Try again later.";

export class Notifications {
  private readonly secondTries = new Set<ReturnType<typeof setTimeout>>();
  private readonly wishes = new SerialQueue();
  private closed = false;

  private constructor(
    private readonly options: NotificationsOptions,
    private readonly signingKey: SigningKeyFile,
    private readonly subscriptions: Subscriptions,
  ) {}

  static async open(options: NotificationsOptions): Promise<Notifications> {
    return new Notifications(
      options,
      new SigningKeyFile(signingKeyPath(options.home)),
      await Subscriptions.open(subscriptionsPath(options.home)),
    );
  }

  async key(): Promise<string> {
    return (await this.signingKey.key()).publicKey;
  }

  turnOn(loginId: string, subscription: DeviceSubscription, sayHello: boolean): Promise<void> {
    const device: Device = { loginId, subscription };
    return this.wishes.run(async () => {
      if (sayHello) await this.sendTheFirstTo(device);
      if (this.options.isLoginCurrent(loginId)) await this.subscriptions.keep(device);
    });
  }

  turnOff(loginId: string): Promise<void> {
    return this.wishes.run(() => this.subscriptions.forgetLogin(loginId));
  }

  async tellEveryDevice(
    notification: ShellNotification,
    isStillWanted: () => boolean = () => true,
  ): Promise<void> {
    const tell = (device: Device) => this.tell(device, notification, isStillWanted);
    await Promise.all(this.subscriptions.list().map(tell));
  }

  close(): void {
    this.closed = true;
    for (const timer of this.secondTries) clearTimeout(timer);
    this.secondTries.clear();
  }

  private async sendTheFirstTo(device: Device): Promise<void> {
    const outcome = await this.send(device, firstNotification);
    if (outcome.kind === "sent") return;
    log(device, `could not send the first notification: ${outcome.why}`);
    await this.subscriptions.forgetLogin(device.loginId);
    throw new Refusal(firstNotificationFailed);
  }

  private async tell(
    device: Device,
    notification: ShellNotification,
    isStillWanted: () => boolean,
  ): Promise<void> {
    const outcome = await this.sendToKept(device, notification);
    if (outcome?.kind === "failed") this.tryAgainLater(device, notification, isStillWanted);
  }

  private tryAgainLater(
    device: Device,
    notification: ShellNotification,
    isStillWanted: () => boolean,
  ): void {
    if (this.closed) return;
    const timer = setTimeout(() => {
      this.secondTries.delete(timer);
      if (isStillWanted()) void this.tellForTheLastTime(device, notification);
    }, secondTryAfterMs);
    this.secondTries.add(timer);
  }

  private async tellForTheLastTime(device: Device, notification: ShellNotification): Promise<void> {
    const outcome = await this.sendToKept(device, notification);
    if (outcome?.kind === "failed") log(device, `could not send a notification: ${outcome.why}`);
  }

  private async sendToKept(
    device: Device,
    notification: ShellNotification,
  ): Promise<PushOutcome | undefined> {
    if (this.closed || !this.subscriptions.has(device)) return undefined;
    if (!this.options.isLoginCurrent(device.loginId)) return this.drop(device, "its login ended");
    const outcome = await this.send(device, notification);
    return outcome.kind === "gone" ? this.drop(device, outcome.why) : outcome;
  }

  private async send(device: Device, notification: ShellNotification): Promise<PushOutcome> {
    try {
      const signingKey = await this.signingKey.key();
      return await sendPush(device.subscription, notification, signingKey, this.options);
    } catch {
      return { kind: "failed", why: "the signing key cannot be read" };
    }
  }

  private async drop(device: Device, why: string): Promise<undefined> {
    try {
      await this.subscriptions.forgetDevice(device);
      log(device, `forgot the device: ${why}`);
    } catch {
      log(device, "could not forget the device");
    }
  }
}

function log({ subscription }: Device, what: string): void {
  console.warn(`web-shell: notifications through ${new URL(subscription.endpoint).host}: ${what}`);
}

import type { SessionId } from "../../../shared/protocol";
import { RequestFailed, RequestRefused, type Connection } from "../connection/connection";
import type { PushSubscriber, SubscriptionHere } from "./browser-push";
import {
  followNotificationChoice,
  forgetNotificationChoice,
  recallNotificationChoice,
  rememberNotificationChoice,
  serverMayNotKnowOfOff,
} from "./notification-choice";

export type NotificationState =
  "off" | "turningOn" | "on" | "unanswered" | "blocked" | "unsupported" | "unreachable" | "failed";

export const notificationTexts: Record<NotificationState, string> = {
  off: "Nothing is sent to this device",
  turningOn: "Turning on…",
  on: "Sent when a command of 30 seconds or more ends and its shell is on no screen",
  unanswered: "Notifications need your permission. Tap On to be asked again.",
  blocked:
    "This browser blocks notifications from web-shell. Allow them in its site settings, then tap On.",
  unsupported: "This browser cannot receive notifications.",
  unreachable: "The server cannot be reached. Try again once it is.",
  failed: "The first notification could not be sent, so this stays off. Try again later.",
};

const statesWithoutFailure: readonly NotificationState[] = ["off", "turningOn", "on"];

const firstNotificationTimeoutMs = 20_000;

export class DeviceNotifications {
  state = $state<NotificationState>(recallNotificationChoice());
  #wishes = 0;
  #lastStep: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly connection: Pick<Connection, "request">,
    private readonly browser: PushSubscriber,
  ) {}

  get text(): string {
    return notificationTexts[this.state];
  }

  get failure(): string | undefined {
    return statesWithoutFailure.includes(this.state) ? undefined : this.text;
  }

  async turnOn(): Promise<void> {
    if (this.state === "on" || this.state === "turningOn") return;
    const isStillWanted = this.#newWish();
    this.state = "turningOn";
    const refusal = await this.#askPermission();
    if (!isStillWanted()) return;
    if (refusal) return this.#settleOn(refusal);
    await this.#inTurn(async () => {
      if (!isStillWanted()) return;
      const outcome = await this.#subscribeAndSayHello();
      if (isStillWanted()) this.#settleOn(outcome);
    });
  }

  async turnOff(): Promise<void> {
    this.#newWish();
    this.#settleOn("off");
    await this.#giveUpTheDevice();
  }

  async keepOn(): Promise<void> {
    if (this.state === "turningOn") return;
    if (recallNotificationChoice() === "off") {
      if (this.state === "on") this.state = "off";
      if (serverMayNotKnowOfOff()) await this.#giveUpTheDevice();
      return;
    }
    const isStillWanted = this.#newWish();
    if (!this.browser.isSupported || this.browser.permission !== "granted") {
      this.#settleOn(this.browser.isSupported ? "blocked" : "unsupported");
      return this.#giveUpTheDevice();
    }
    this.state = "on";
    await this.#inTurn(async () => {
      if (!isStillWanted()) return;
      const staysOn = await this.#handOverAgain().catch(isLostConnection);
      if (!staysOn && isStillWanted()) this.state = "off";
    });
  }

  followOtherTabs(): () => void {
    return followNotificationChoice((choice) => {
      if (this.state === "turningOn" || this.state === choice) return;
      this.#newWish();
      this.state = choice;
    });
  }

  async clearShell(sessionId: SessionId): Promise<void> {
    await this.#closeShown((shown) => shown === sessionId);
  }

  async forget(): Promise<void> {
    this.#newWish();
    this.state = "off";
    forgetNotificationChoice();
    await Promise.all([this.#closeShown(() => true), this.#inTurn(() => this.#giveUpTheAddress())]);
  }

  #newWish(): () => boolean {
    const wish = ++this.#wishes;
    return () => wish === this.#wishes;
  }

  #settleOn(state: NotificationState): void {
    this.state = state;
    if (state === "on") rememberNotificationChoice("on");
    else if (recallNotificationChoice() === "on") rememberNotificationChoice("off");
  }

  #inTurn(step: () => Promise<void>): Promise<void> {
    const done = this.#lastStep.then(step);
    this.#lastStep = done.catch(() => undefined);
    return done;
  }

  async #askPermission(): Promise<NotificationState | undefined> {
    if (!this.browser.isSupported) return "unsupported";
    const answer = await this.browser.askPermission();
    if (answer === "granted") return undefined;
    return answer === "denied" ? "blocked" : "unanswered";
  }

  async #subscribeAndSayHello(): Promise<NotificationState> {
    if (!(await this.browser.hasWorker().catch(() => false))) return "unsupported";
    let subscription: SubscriptionHere | undefined;
    try {
      const { key } = await this.connection.request({ type: "notificationKey" });
      subscription = await this.#subscriptionFor(key).catch(() => undefined);
      if (!subscription) return "failed";
      rememberNotificationChoice("off");
      await this.connection.request(
        { type: "turnOnNotifications", subscription: subscription.device, sayHello: true },
        firstNotificationTimeoutMs,
      );
      return "on";
    } catch (error) {
      await subscription?.giveUp().catch(() => undefined);
      return error instanceof RequestRefused ? "failed" : "unreachable";
    }
  }

  async #handOverAgain(): Promise<true> {
    const { key } = await this.connection.request({ type: "notificationKey" });
    const { device: subscription } = await this.#subscriptionFor(key);
    await this.connection.request({ type: "turnOnNotifications", subscription, sayHello: false });
    return true;
  }

  async #subscriptionFor(key: string): Promise<SubscriptionHere> {
    const known = await this.browser.subscription();
    if (known?.key === key) return known;
    await known?.giveUp();
    return this.browser.subscribe(key);
  }

  async #giveUpTheDevice(): Promise<void> {
    await this.#inTurn(async () => {
      await this.#giveUpTheAddress();
      const isTold = await this.connection.request({ type: "turnOffNotifications" }).then(
        () => true,
        () => false,
      );
      if (isTold && serverMayNotKnowOfOff()) forgetNotificationChoice();
    });
  }

  async #giveUpTheAddress(): Promise<void> {
    if (!this.browser.isSupported) return;
    const subscription = await this.browser.subscription().catch(() => undefined);
    await subscription?.giveUp().catch(() => undefined);
  }

  async #closeShown(isClosed: (sessionId: SessionId | null) => boolean): Promise<void> {
    if (this.browser.isSupported) await this.browser.closeShown(isClosed).catch(() => undefined);
  }
}

function isLostConnection(error: unknown): boolean {
  return error instanceof RequestFailed && !(error instanceof RequestRefused);
}

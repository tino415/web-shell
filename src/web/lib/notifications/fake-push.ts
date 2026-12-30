import type { SessionId } from "../../../shared/protocol";
import type { PushSubscriber, SubscriptionHere } from "./browser-push";

export class FakePush implements PushSubscriber {
  isSupported = true;
  permission: NotificationPermission = "default";
  answer: NotificationPermission = "granted";
  workerIsRegistered = true;
  refusesToSubscribe = false;
  current: SubscriptionHere | undefined;
  shown: (SessionId | null)[] = [];
  private made = 0;

  askPermission = async () => (this.permission = this.answer);
  hasWorker = async () => this.workerIsRegistered;
  subscription = async () => this.current;

  async subscribe(key: string): Promise<SubscriptionHere> {
    if (this.refusesToSubscribe) throw new DOMException("refused", "AbortError");
    if (this.current) throw new DOMException("another key", "InvalidStateError");
    const subscription: SubscriptionHere = {
      key,
      device: {
        endpoint: `https://push.test/${++this.made}`,
        keys: { p256dh: "public", auth: "secret" },
      },
      giveUp: async () => {
        if (this.current === subscription) this.current = undefined;
      },
    };
    this.current = subscription;
    return subscription;
  }

  async closeShown(isClosed: (sessionId: SessionId | null) => boolean): Promise<void> {
    this.shown = this.shown.filter((sessionId) => !isClosed(sessionId));
  }
}

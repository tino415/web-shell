import type { DeviceSubscription, SessionId } from "../../../shared/protocol";

export interface PushSubscriber {
  readonly isSupported: boolean;
  readonly permission: NotificationPermission;
  askPermission(): Promise<NotificationPermission>;
  hasWorker(): Promise<boolean>;
  subscription(): Promise<SubscriptionHere | undefined>;
  subscribe(key: string): Promise<SubscriptionHere>;
  closeShown(isClosed: (sessionId: SessionId | null) => boolean): Promise<void>;
}

export interface SubscriptionHere {
  key: string;
  device: DeviceSubscription;
  giveUp(): Promise<void>;
}

const longestInstallMs = 10_000;

export const browserPush: PushSubscriber = {
  get isSupported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  },
  get permission() {
    return Notification.permission;
  },
  askPermission: () => Notification.requestPermission(),
  hasWorker: async () => (await activeRegistration()) !== undefined,
  async subscription() {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager.getSubscription();
    return subscription ? subscriptionHere(subscription) : undefined;
  },
  async subscribe(key) {
    const registration = await activeRegistration();
    if (!registration) throw new Error("no service worker is registered");
    return subscriptionHere(
      await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      }),
    );
  },
  async closeShown(isClosed) {
    const registration = await navigator.serviceWorker.getRegistration("/");
    for (const shown of (await registration?.getNotifications()) ?? []) {
      if (isClosed(shown.data?.sessionId ?? null)) shown.close();
    }
  },
};

async function activeRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration || registration.active) return registration;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), longestInstallMs)),
  ]);
}

function subscriptionHere(subscription: PushSubscription): SubscriptionHere {
  const bytesOf = (name: PushEncryptionKeyName) => base64Url(subscription.getKey(name));
  return {
    key: base64Url(subscription.options.applicationServerKey),
    device: {
      endpoint: subscription.endpoint,
      keys: { p256dh: bytesOf("p256dh"), auth: bytesOf("auth") },
    },
    async giveUp() {
      await subscription.unsubscribe();
    },
  };
}

function base64Url(buffer: ArrayBuffer | null): string {
  const characters = [...new Uint8Array(buffer ?? new ArrayBuffer(0))];
  return btoa(String.fromCharCode(...characters))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

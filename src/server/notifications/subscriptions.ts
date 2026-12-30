import { join } from "node:path";
import type { DeviceSubscription } from "../../shared/protocol";
import { SerialQueue, writePrivateJson } from "../http/auth/private-file";
import { readUndamagedJson } from "./stored-json";

export interface Device {
  loginId: string;
  subscription: DeviceSubscription;
}

export function subscriptionsPath(home: string): string {
  return join(home, "push-subscriptions.json");
}

export class Subscriptions {
  private readonly queue = new SerialQueue();

  private constructor(
    private readonly path: string,
    private devices: Device[],
  ) {}

  static async open(path: string): Promise<Subscriptions> {
    const stored = await readUndamagedJson(path);
    return new Subscriptions(path, Array.isArray(stored) ? stored.filter(isDevice) : []);
  }

  list(): readonly Device[] {
    return this.devices;
  }

  has(device: Device): boolean {
    return this.devices.some((known) => isSameDevice(known, device));
  }

  async keep(device: Device): Promise<void> {
    await this.change((devices) => {
      if (devices.some((known) => isSameDevice(known, device))) return devices;
      const others = devices.filter(
        ({ loginId, subscription }) =>
          loginId !== device.loginId && subscription.endpoint !== device.subscription.endpoint,
      );
      return [...others, device];
    });
  }

  async forgetLogin(loginId: string): Promise<void> {
    await this.forget((known) => known.loginId === loginId);
  }

  async forgetDevice(device: Device): Promise<void> {
    await this.forget((known) => isSameDevice(known, device));
  }

  private async forget(isForgotten: (device: Device) => boolean): Promise<void> {
    await this.change((devices) =>
      devices.some(isForgotten) ? devices.filter((known) => !isForgotten(known)) : devices,
    );
  }

  private async change(nextDevices: (devices: Device[]) => Device[]): Promise<void> {
    await this.queue.run(async () => {
      const devices = nextDevices(this.devices);
      if (devices === this.devices) return;
      await writePrivateJson(this.path, devices);
      this.devices = devices;
    });
  }
}

function isSameDevice(one: Device, other: Device): boolean {
  return (
    one.loginId === other.loginId &&
    one.subscription.endpoint === other.subscription.endpoint &&
    one.subscription.keys.p256dh === other.subscription.keys.p256dh &&
    one.subscription.keys.auth === other.subscription.keys.auth
  );
}

function isDevice(value: unknown): value is Device {
  if (!isRecord(value) || !isRecord(value.subscription)) return false;
  const { endpoint, keys } = value.subscription;
  return (
    typeof value.loginId === "string" &&
    typeof endpoint === "string" &&
    URL.canParse(endpoint) &&
    isRecord(keys) &&
    typeof keys.p256dh === "string" &&
    typeof keys.auth === "string"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

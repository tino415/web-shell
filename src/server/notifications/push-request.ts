import { generateRequestDetails } from "web-push";
import type { DeviceSubscription } from "../../shared/protocol";
import type { ShellNotification } from "../../shared/shell-notification";
import type { SigningKey } from "./signing-key";

export type PushOutcome = { kind: "sent" } | { kind: "gone" | "failed"; why: string };

export interface PushOptions {
  subject: string;
  fetch: typeof fetch;
  timeoutMs?: number;
}

const oneDayInSeconds = 86_400;
const defaultTimeoutMs = 10_000;
const statusesOfAGoneDevice: readonly number[] = [403, 404, 410];

export function subjectOf(origin: string): string {
  return origin.startsWith("https:") ? origin : "mailto:web-shell@localhost";
}

export async function sendPush(
  { endpoint, keys }: DeviceSubscription,
  notification: ShellNotification,
  signingKey: SigningKey,
  options: PushOptions,
): Promise<PushOutcome> {
  try {
    const { headers, body } = generateRequestDetails(
      { endpoint, keys },
      JSON.stringify(notification),
      {
        vapidDetails: { subject: options.subject, ...signingKey },
        TTL: oneDayInSeconds,
        urgency: "high",
      },
    );
    const response = await options.fetch(endpoint, {
      method: "POST",
      headers: headersForFetch(headers),
      body: new Uint8Array(body),
      redirect: "manual",
      signal: AbortSignal.timeout(options.timeoutMs ?? defaultTimeoutMs),
    });
    await response.body?.cancel();
    return outcomeOf(response.status);
  } catch (error) {
    return { kind: "failed", why: nameOf(error) };
  }
}

function headersForFetch(headers: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers)
      .filter(([name]) => name !== "Content-Length")
      .map(([name, value]) => [name, String(value)]),
  );
}

function outcomeOf(status: number): PushOutcome {
  if (status >= 200 && status < 300) return { kind: "sent" };
  const kind = statusesOfAGoneDevice.includes(status) ? "gone" : "failed";
  return { kind, why: `answered ${status}` };
}

// The message of an error can hold the address of the device.
function nameOf(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  const { code } = (error.cause ?? {}) as { code?: unknown };
  return typeof code === "string" ? code : error.name;
}

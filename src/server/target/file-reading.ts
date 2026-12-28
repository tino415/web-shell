import type { FileReading, UnreadReason } from "../../shared/files";
import { AgentProtocolError, takeFields } from "../agent/wire";

export function parseFileReading(payload: Buffer, limit: number): FileReading {
  const { fields, rest } = takeFields(payload, 1);
  const answer = fields[0]!;
  const reason = unreadReasons.get(answer);
  if (reason !== undefined) return { read: false, reason };
  if (answer !== "read") {
    throw new AgentProtocolError(`unexpected file reading: ${JSON.stringify(answer)}`);
  }
  const bytes = rest.subarray(0, limit);
  const encoding = encodingOf(bytes);
  if (encoding === undefined) return { read: false, reason: "notText" };
  const truncated = rest.length > limit;
  const text = new TextDecoder(encoding).decode(bytes, { stream: truncated });
  return { read: true, text, truncated };
}

const unreadReasons: ReadonlyMap<string, UnreadReason> = new Map([
  ["missing", "missing"],
  ["not-a-file", "notAFile"],
  ["denied", "denied"],
]);

function encodingOf(bytes: Buffer): string | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  return bytes.includes(0) ? undefined : "utf-8";
}

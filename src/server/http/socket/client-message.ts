import { maxLineLength } from "../../../shared/line-limit";
import type {
  BlockSignal,
  ClientMessage,
  DeviceSubscription,
  TerminalSize,
} from "../../../shared/protocol";
import { textWriteLimit, type ExpectedOnDisk } from "../../../shared/text-files";

export interface RefusedRequest {
  type: "refused";
  requestId: string;
  reason: string;
}

export function parseClientMessage(text: string): ClientMessage | RefusedRequest | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(value) || typeof value.type !== "string" || !Object.hasOwn(parsers, value.type)) {
    return undefined;
  }
  try {
    return parsers[value.type as ClientMessage["type"]](value);
  } catch (error) {
    if (error instanceof InvalidField) return refusal(value, error.reason);
    throw error;
  }
}

function refusal(fields: Fields, reason: string): RefusedRequest | undefined {
  try {
    return { type: "refused", requestId: identifier(fields, "requestId"), reason };
  } catch {
    return undefined;
  }
}

type Fields = Record<string, unknown>;
type ParserOf<K extends ClientMessage["type"]> = (
  fields: Fields,
) => Extract<ClientMessage, { type: K }>;

const parsers: { [K in ClientMessage["type"]]: ParserOf<K> } = {
  createSession: (m) => ({
    type: "createSession",
    requestId: identifier(m, "requestId"),
    targetId: identifier(m, "targetId"),
  }),
  closeSession: (m) => ({
    type: "closeSession",
    requestId: identifier(m, "requestId"),
    sessionId: identifier(m, "sessionId"),
  }),
  attachSession: (m) => ({
    type: "attachSession",
    requestId: identifier(m, "requestId"),
    sessionId: identifier(m, "sessionId"),
  }),
  run: (m) => ({
    type: "run",
    requestId: identifier(m, "requestId"),
    sessionId: identifier(m, "sessionId"),
    line: line(m),
    size: terminalSize(m.size),
  }),
  readLines: (m) => ({
    type: "readLines",
    requestId: identifier(m, "requestId"),
    sessionId: identifier(m, "sessionId"),
    line: line(m),
  }),
  runLine: (m) => ({ type: "runLine", ...fileOnMachine(m), line: line(m) }),
  input: (m) => ({
    type: "input",
    blockId: identifier(m, "blockId"),
    data: text(m, "data", maxInputLength),
  }),
  resize: (m) => ({
    type: "resize",
    blockId: identifier(m, "blockId"),
    size: terminalSize(m.size),
  }),
  signal: (m) => ({ type: "signal", blockId: identifier(m, "blockId"), signal: blockSignal(m) }),
  removeBlock: (m) => ({
    type: "removeBlock",
    requestId: identifier(m, "requestId"),
    blockId: identifier(m, "blockId"),
  }),
  complete: (m) => {
    const completed = line(m);
    return {
      type: "complete",
      requestId: identifier(m, "requestId"),
      sessionId: identifier(m, "sessionId"),
      line: completed,
      cursor: integer(m.cursor, 0, completed.length),
    };
  },
  history: (m) => ({
    type: "history",
    requestId: identifier(m, "requestId"),
    sessionId: identifier(m, "sessionId"),
    query: text(m, "query", maxLineLength),
    limit: integer(m.limit, 1, maxHistoryLimit),
  }),
  browse: (m) => ({ type: "browse", ...fileOnMachine(m) }),
  measureFolder: (m) => ({ type: "measureFolder", ...fileOnMachine(m) }),
  readFile: (m) => ({ type: "readFile", ...fileOnMachine(m) }),
  statFile: (m) => ({ type: "statFile", ...fileOnMachine(m) }),
  readTextFile: (m) => ({ type: "readTextFile", ...fileOnMachine(m) }),
  writeTextFile: (m) => ({
    type: "writeTextFile",
    ...fileOnMachine(m),
    text: text(m, "text", textWriteLimit),
    ...(m.expected === undefined ? {} : { expected: expectedOnDisk(m.expected) }),
  }),
  makeDirectory: (m) => ({ type: "makeDirectory", ...fileOnMachine(m) }),
  connectTarget: (m) => ({
    type: "connectTarget",
    requestId: identifier(m, "requestId"),
    targetId: identifier(m, "targetId"),
  }),
  saveCommand: (m) => ({
    type: "saveCommand",
    requestId: identifier(m, "requestId"),
    line: line(m),
  }),
  forgetCommand: (m) => ({
    type: "forgetCommand",
    requestId: identifier(m, "requestId"),
    line: line(m),
  }),
  notificationKey: (m) => ({ type: "notificationKey", requestId: identifier(m, "requestId") }),
  turnOnNotifications: (m) => ({
    type: "turnOnNotifications",
    requestId: identifier(m, "requestId"),
    subscription: deviceSubscription(m.subscription),
    sayHello: yesOrNo(m, "sayHello"),
  }),
  turnOffNotifications: (m) => ({
    type: "turnOffNotifications",
    requestId: identifier(m, "requestId"),
  }),
  watchSession: (m) => ({
    type: "watchSession",
    sessionId: m.sessionId === null ? null : identifier(m, "sessionId"),
  }),
};

const maxIdentifierLength = 128;
const maxPathLength = 4096;
const maxInputLength = 256 * 1024;
const maxHistoryLimit = 1000;
const maxTerminalDimension = 1000;
const maxEndpointLength = 2048;
const publicKeyBytes = 65;
const authSecretBytes = 16;
const blockSignals: readonly BlockSignal[] = ["INT", "TERM", "KILL", "HUP", "QUIT"];

class InvalidField extends Error {
  readonly reason: string;

  constructor(reason = "The request is malformed.") {
    super(reason);
    this.reason = reason;
  }
}

function line(fields: Fields): string {
  const value = fields.line;
  if (typeof value === "string" && value.length > maxLineLength) {
    throw new InvalidField(`The line is longer than ${maxLineLength} characters.`);
  }
  return text(fields, "line", maxLineLength);
}

function identifier(fields: Fields, name: string): string {
  const value = text(fields, name, maxIdentifierLength);
  if (value.length === 0) throw new InvalidField();
  return value;
}

function fileOnMachine(fields: Fields): { requestId: string; targetId: string; path: string } {
  return {
    requestId: identifier(fields, "requestId"),
    targetId: identifier(fields, "targetId"),
    path: absolutePath(fields, "path"),
  };
}

function expectedOnDisk(value: unknown): ExpectedOnDisk {
  if (value === "absent") return value;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new InvalidField();
  return value;
}

function absolutePath(fields: Fields, name: string): string {
  const value = text(fields, name, maxPathLength);
  if (!value.startsWith("/") || value.includes("\0")) throw new InvalidField();
  return value;
}

function deviceSubscription(value: unknown): DeviceSubscription {
  if (!isRecord(value) || !isRecord(value.keys)) throw new InvalidField();
  return {
    endpoint: httpsUrl(value, "endpoint"),
    keys: {
      p256dh: base64Url(value.keys, "p256dh", publicKeyBytes),
      auth: base64Url(value.keys, "auth", authSecretBytes),
    },
  };
}

function httpsUrl(fields: Fields, name: string): string {
  const value = text(fields, name, maxEndpointLength);
  if (!URL.canParse(value) || new URL(value).protocol !== "https:") throw new InvalidField();
  return value;
}

function base64Url(fields: Fields, name: string, bytes: number): string {
  const value = text(fields, name, Math.ceil((bytes * 4) / 3));
  if (!/^[A-Za-z0-9_-]+$/.test(value) || Buffer.from(value, "base64url").length !== bytes) {
    throw new InvalidField();
  }
  return value;
}

function yesOrNo(fields: Fields, name: string): boolean {
  const value = fields[name];
  if (typeof value !== "boolean") throw new InvalidField();
  return value;
}

function text(fields: Fields, name: string, maxLength: number): string {
  const value = fields[name];
  if (typeof value !== "string" || value.length > maxLength) throw new InvalidField();
  return value;
}

function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new InvalidField();
  }
  return value;
}

function terminalSize(value: unknown): TerminalSize {
  if (!isRecord(value)) throw new InvalidField();
  return {
    cols: integer(value.cols, 1, maxTerminalDimension),
    rows: integer(value.rows, 1, maxTerminalDimension),
  };
}

function blockSignal(fields: Fields): BlockSignal {
  const signal = blockSignals.find((candidate) => candidate === fields.signal);
  if (!signal) throw new InvalidField();
  return signal;
}

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

import type { BlockSignal, ClientMessage, TerminalSize } from "../../../shared/protocol";

export function parseClientMessage(text: string): ClientMessage | undefined {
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
    if (error instanceof InvalidField) return undefined;
    throw error;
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
    line: text(m, "line", maxLineLength),
    size: terminalSize(m.size),
  }),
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
    const line = text(m, "line", maxLineLength);
    return {
      type: "complete",
      requestId: identifier(m, "requestId"),
      sessionId: identifier(m, "sessionId"),
      line,
      cursor: integer(m.cursor, 0, line.length),
    };
  },
  history: (m) => ({
    type: "history",
    requestId: identifier(m, "requestId"),
    sessionId: identifier(m, "sessionId"),
    query: text(m, "query", maxLineLength),
    limit: integer(m.limit, 1, maxHistoryLimit),
  }),
  connectTarget: (m) => ({
    type: "connectTarget",
    requestId: identifier(m, "requestId"),
    targetId: identifier(m, "targetId"),
  }),
  saveCommand: (m) => ({
    type: "saveCommand",
    requestId: identifier(m, "requestId"),
    line: text(m, "line", maxSavedLineLength),
  }),
  forgetCommand: (m) => ({
    type: "forgetCommand",
    requestId: identifier(m, "requestId"),
    line: text(m, "line", maxSavedLineLength),
  }),
};

const maxIdentifierLength = 128;
const maxLineLength = 64 * 1024;
const maxInputLength = 256 * 1024;
const maxSavedLineLength = 4096;
const maxHistoryLimit = 1000;
const maxTerminalDimension = 1000;
const blockSignals: readonly BlockSignal[] = ["INT", "TERM", "KILL", "HUP", "QUIT"];

class InvalidField extends Error {}

function identifier(fields: Fields, name: string): string {
  const value = text(fields, name, maxIdentifierLength);
  if (value.length === 0) throw new InvalidField();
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

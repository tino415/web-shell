export type ReplyStatus = "ok" | "error" | "timeout";

export interface AgentReply {
  id: number;
  status: ReplyStatus;
  payload: Buffer;
}

export class AgentProtocolError extends Error {}

export class UnencodableRequestError extends Error {}

export type RequestField = string | FieldAsFile;

export interface FieldAsFile {
  asFile: string;
}

export function encodeRequest(
  id: number,
  deadlineMs: number,
  request: string,
  fields: readonly RequestField[],
): string {
  const encoded = [request, ...fields].map((field) =>
    typeof field === "string" ? encodeField(field) : encodeFieldAsFile(field),
  );
  return `${id} ${Math.max(1, Math.round(deadlineMs))} ${encoded.join(" ")}\n`;
}

export function encodeField(value: string): string {
  if (value.includes("\0")) {
    throw new UnencodableRequestError("a request field cannot hold a NUL byte");
  }
  let encoded = "_";
  for (const byte of Buffer.from(value, "utf8")) {
    encoded += isSafeByte(byte)
      ? String.fromCharCode(byte)
      : `%${byte.toString(16).padStart(2, "0")}`;
  }
  return encoded;
}

function encodeFieldAsFile(field: FieldAsFile): string {
  return `@${Buffer.from(field.asFile, "utf8").toString("base64")}`;
}

const safeBytes = /^[A-Za-z0-9_./,:@+=-]$/;

function isSafeByte(byte: number): boolean {
  return byte < 0x80 && safeBytes.test(String.fromCharCode(byte));
}

export class ReplyParser {
  #pending: Buffer = Buffer.alloc(0);
  #header: ReplyHeader | null = null;

  push(chunk: Buffer): AgentReply[] {
    this.#pending = Buffer.concat([this.#pending, chunk]);
    const replies: AgentReply[] = [];
    for (let reply = this.#next(); reply; reply = this.#next()) replies.push(reply);
    return replies;
  }

  #next(): AgentReply | null {
    if (!this.#header) {
      const newline = this.#pending.indexOf(0x0a);
      if (newline < 0) return null;
      this.#header = parseHeader(this.#pending.subarray(0, newline).toString("latin1"));
      this.#pending = this.#pending.subarray(newline + 1);
    }
    const { length, ...header } = this.#header;
    if (this.#pending.length < length) return null;
    const payload = Buffer.from(this.#pending.subarray(0, length));
    this.#pending = this.#pending.subarray(length);
    this.#header = null;
    return { ...header, payload };
  }
}

const headerPattern = /^(\d+) (ok|error|timeout) (\d+)$/;

interface ReplyHeader {
  id: number;
  status: ReplyStatus;
  length: number;
}

function parseHeader(line: string): ReplyHeader {
  const match = headerPattern.exec(line);
  if (!match) throw new AgentProtocolError(`unexpected reply header: ${JSON.stringify(line)}`);
  return { id: Number(match[1]), status: match[2] as ReplyStatus, length: Number(match[3]) };
}

export function splitFields(payload: Buffer): string[] {
  const fields: string[] = [];
  let start = 0;
  for (let end = payload.indexOf(0, start); end >= 0; end = payload.indexOf(0, start)) {
    fields.push(payload.subarray(start, end).toString("utf8"));
    start = end + 1;
  }
  if (start < payload.length) fields.push(payload.subarray(start).toString("utf8"));
  return fields;
}

export function takeFields(payload: Buffer, count: number): { fields: string[]; rest: Buffer } {
  const fields: string[] = [];
  let start = 0;
  while (fields.length < count) {
    const end = payload.indexOf(0, start);
    if (end < 0) throw new AgentProtocolError(`expected ${count} fields in the reply`);
    fields.push(payload.subarray(start, end).toString("utf8"));
    start = end + 1;
  }
  return { fields, rest: payload.subarray(start) };
}

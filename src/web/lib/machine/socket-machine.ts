import type { TargetSummary } from "../../../shared/machine";
import type { ApiPath, ApiRoutes, Machine } from "../../../shared/protocol";
import {
  textReadLimit,
  textWriteLimit,
  type FileFailure,
  type FileRefusal,
} from "../../../shared/text-files";
import {
  RequestFailed,
  type AnswerTo,
  type Connection,
  type Request,
} from "../connection/connection";
import { MachineError, type MachineClient, type MachineErrorCode } from "./client";
import { splitMachine } from "./machine-path";

export interface MachinesOverSocket {
  connection: Pick<Connection, "request" | "currentStatus">;
  targets: () => readonly TargetSummary[];
}

type Routes = {
  [P in ApiPath]: (request: ApiRoutes[P]["request"]) => Promise<ApiRoutes[P]["response"]>;
};

export function socketMachine(machines: MachinesOverSocket): MachineClient {
  const routes: Routes = {
    "/api/machine": () => localMachine(machines),
    "/api/files/list": ({ path }) => listFolder(machines, path),
    "/api/files/stat": ({ path }) => statFile(machines, path),
    "/api/files/read": ({ path }) => readFile(machines, path),
    "/api/files/write": (request) => writeFile(machines, request),
    "/api/files/make-directory": ({ path }) => makeDirectory(machines, path),
  };
  return { call: (path, request) => routes[path](request) };
}

export interface AnnouncedMachines extends MachinesOverSocket {
  connection: Pick<Connection, "request" | "currentStatus" | "onMessage">;
}

export function onceItsMachinesAreNamed(
  machine: MachineClient,
  machines: AnnouncedMachines,
): MachineClient {
  return {
    call: async (path, request) => {
      await untilNamed(machines);
      return machine.call(path, request);
    },
  };
}

async function untilNamed({ connection, targets }: AnnouncedMachines): Promise<void> {
  if (connection.currentStatus.kind === "open" && targets().length > 0) return;
  await new Promise<void>((resolve) => {
    const stopListening = connection.onMessage(({ type }) => {
      if (type !== "ready") return;
      stopListening();
      resolve();
    });
  });
}

async function localMachine(machines: MachinesOverSocket): Promise<Machine> {
  const { id, facts } = localTarget(machines);
  if (!facts) await ask(machines, { type: "connectTarget", targetId: id });
  const found = facts ?? localTarget(machines).facts;
  if (!found) throw new MachineError("failed", "The home folder is not known.");
  return { home: found.home, user: found.user, host: found.hostname };
}

async function listFolder(machines: MachinesOverSocket, path: string) {
  const { reading } = await ask(machines, { type: "browse", ...placeOf(machines, path) });
  if (reading.opened) return { path, entries: reading.entries };
  const { reason } = reading;
  if (reason === "notADirectory") {
    throw new MachineError("invalid-path", `Not read: ${path} is not a folder`);
  }
  throw refusalOf({ done: false, failure: reason }, path, "Not read");
}

async function statFile(machines: MachinesOverSocket, path: string) {
  const { stat } = await ask(machines, { type: "statFile", ...placeOf(machines, path) });
  if (!stat.done) throw refusalOf(stat, path, "Not read");
  const { kind, size, modifiedMs } = stat;
  return { path, kind, size, modifiedMs };
}

async function readFile(machines: MachinesOverSocket, path: string) {
  const { reading } = await ask(machines, { type: "readTextFile", ...placeOf(machines, path) });
  if (!reading.done) throw refusalOf(reading, path, "Not read");
  return { path, text: reading.text, modifiedMs: reading.modifiedMs };
}

async function writeFile(
  machines: MachinesOverSocket,
  { path, text, expectedModifiedMs }: ApiRoutes["/api/files/write"]["request"],
) {
  const place = placeOf(machines, path);
  if (new TextEncoder().encode(text).length > textWriteLimit) {
    throw refusalOf({ done: false, failure: "tooLarge" }, path, "Not saved");
  }
  const expected = expectedModifiedMs === undefined ? {} : { expected: expectedModifiedMs };
  const { writing } = await ask(
    machines,
    { type: "writeTextFile", ...place, text, ...expected },
    writeTimeoutMs,
  );
  if (!writing.done) throw refusalOf(writing, path, "Not saved");
  return { path, modifiedMs: writing.modifiedMs };
}

async function makeDirectory(machines: MachinesOverSocket, path: string) {
  const { making } = await ask(machines, { type: "makeDirectory", ...placeOf(machines, path) });
  if (!making.done) throw refusalOf(making, path, "Not made");
  return { path };
}

const requestTimeoutMs = 30_000;
const writeTimeoutMs = 60_000;

async function ask<M extends Request>(
  { connection }: MachinesOverSocket,
  message: M,
  timeoutMs = requestTimeoutMs,
): Promise<AnswerTo[M["type"]]> {
  try {
    return await connection.request(message, timeoutMs);
  } catch (error) {
    if (!(error instanceof RequestFailed)) throw error;
    if (connection.currentStatus.kind === "loggedOut") {
      throw new MachineError("logged-out", "You are logged out. Log in again.");
    }
    if (connection.currentStatus.kind !== "open") {
      throw new MachineError("unreachable", "The server cannot be reached. Try again once it is.");
    }
    throw new MachineError("failed", error.message);
  }
}

export interface Place {
  targetId: string;
  path: string;
}

export function placeOf(machines: MachinesOverSocket, whole: string): Place {
  const { machine, path } = splitMachine(whole);
  if (machine === undefined) return { targetId: localTarget(machines).id, path };
  const target = machines.targets().find(({ kind, label }) => kind === "ssh" && label === machine);
  if (!target) throw new MachineError("invalid-path", `There is no machine named ${machine}.`);
  return { targetId: target.id, path };
}

function localTarget({ targets }: MachinesOverSocket): TargetSummary {
  const local = targets().find(({ kind }) => kind === "local");
  if (!local) throw new MachineError("unreachable", "The server has not named its machines yet.");
  return local;
}

function refusalOf({ failure }: FileRefusal, path: string, outcome: Outcome): MachineError {
  return new MachineError(codes[failure], `${outcome}: ${reasons[failure](path, outcome)}`);
}

type Outcome = "Not read" | "Not saved" | "Not made";

const codes: Record<FileFailure, MachineErrorCode> = {
  missing: "not-found",
  changed: "changed-on-disk",
  exists: "exists",
  denied: "permission-denied",
  tooLarge: "too-large",
  notText: "binary",
  notConnected: "not-connected",
  isADirectory: "is-a-directory",
  notAFile: "failed",
};

const reasons: Record<FileFailure, (path: string, outcome: Outcome) => string> = {
  missing: (path) => `${path} does not exist`,
  changed: (path) => `${path} changed on disk`,
  exists: (path) => `${path} exists`,
  denied: (path, outcome) =>
    outcome === "Not saved"
      ? `permission denied for ${path} or its folder`
      : `permission denied for ${path}`,
  tooLarge: (path, outcome) =>
    outcome === "Not saved"
      ? `the text is over ${textWriteLimit / 1000} kB`
      : `${path} is over ${textReadLimit / 1000} kB`,
  notText: (path) => `${path} is not UTF-8 text`,
  notConnected: (path) =>
    `${splitMachine(path).machine ?? "the server's machine"} is not connected; open a shell on it and try again`,
  isADirectory: (path) => `${path} is a folder`,
  notAFile: (path) => `${path} is not a file`,
};

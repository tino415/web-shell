import type { ApiPath, ApiRoutes } from "../../../shared/protocol";
import { MachineError, type MachineClient } from "../machine/client";

type Handler = (request: unknown) => unknown;

export interface FakeMachine {
  machine: MachineClient;
  calls: { path: ApiPath; request: unknown }[];
  answer(path: ApiPath, handler: Handler): void;
}

export function createFakeMachine(): FakeMachine {
  const handlers = new Map<ApiPath, Handler[]>();
  const fake: FakeMachine = {
    calls: [],
    answer(path, handler) {
      handlers.set(path, [...(handlers.get(path) ?? []), handler]);
    },
    machine: {
      async call<P extends ApiPath>(path: P, request: ApiRoutes[P]["request"]) {
        fake.calls.push({ path, request });
        const queue = handlers.get(path) ?? [];
        const handler = queue.length > 1 ? queue.shift() : queue[0];
        if (!handler) throw new MachineError("failed", `No answer for ${path}`);
        return handler(request) as ApiRoutes[P]["response"];
      },
    },
  };
  return fake;
}

export function refuse(code: ConstructorParameters<typeof MachineError>[0], message: string) {
  return () => {
    throw new MachineError(code, message);
  };
}

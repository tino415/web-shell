import type { ApiPath, ApiRoutes } from "../../../shared/protocol";

export type MachineErrorCode =
  | "not-found"
  | "changed-on-disk"
  | "exists"
  | "permission-denied"
  | "too-large"
  | "binary"
  | "not-connected"
  | "is-a-directory"
  | "invalid-path"
  | "failed"
  | "logged-out"
  | "unreachable";

export class MachineError extends Error {
  override readonly name = "MachineError";

  constructor(
    readonly code: MachineErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface MachineClient {
  call<P extends ApiPath>(
    path: P,
    request: ApiRoutes[P]["request"],
  ): Promise<ApiRoutes[P]["response"]>;
}

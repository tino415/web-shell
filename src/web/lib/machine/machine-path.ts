import type { TargetSummary } from "../../../shared/machine";

export interface MachinePath {
  machine?: string;
  path: string;
}

export function splitMachine(path: string): MachinePath {
  const [, machine, rest] = /^\/([^/]+):(\/.*)?$/s.exec(path) ?? [];
  return machine === undefined ? { path } : { machine, path: rest ?? "/" };
}

export function withMachine({ machine, path }: MachinePath): string {
  return machine === undefined ? path : `/${machine}:${path}`;
}

export function pathOnOneOf(
  targets: readonly TargetSummary[],
  targetId: string,
  path: string,
): string | undefined {
  const target = targets.find(({ id }) => id === targetId);
  return target && pathOnTarget(target, path);
}

export function pathOnTarget(target: TargetSummary, path: string): string | undefined {
  const machine = target.kind === "ssh" ? target.label : undefined;
  const written = withMachine({ machine, path });
  const read = splitMachine(written);
  return read.machine === machine && read.path === path ? written : undefined;
}

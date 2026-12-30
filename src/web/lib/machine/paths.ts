import { splitMachine } from "./machine-path";

export function joinPath(directory: string, name: string): string {
  return asDirectory(directory) + name.replace(/^\/+/, "");
}

export function parentOf(path: string): string {
  const trimmed = withoutTrailingSlashes(path);
  const lastSlash = trimmed.lastIndexOf("/");
  return lastSlash <= 0 ? "/" : trimmed.slice(0, lastSlash);
}

export function baseName(path: string): string {
  const trimmed = withoutTrailingSlashes(path);
  return trimmed.slice(trimmed.lastIndexOf("/") + 1);
}

export function extensionOf(path: string): string {
  const name = baseName(path);
  const lastDot = name.lastIndexOf(".");
  return lastDot <= 0 ? "" : name.slice(lastDot + 1).toLowerCase();
}

export function abbreviateHome(path: string, home: string): string {
  const namesAMachine = splitMachine(path).machine !== undefined;
  if (namesAMachine || !isInside(path, home)) return path;
  return "~" + path.slice(withoutTrailingSlashes(home).length);
}

export function expandHome(path: string, home: string): string {
  if (path === "~") return withoutTrailingSlashes(home) || "/";
  if (path.startsWith("~/")) return joinPath(home, path.slice(2));
  return path;
}

export function asDirectory(path: string): string {
  return withoutTrailingSlashes(path) + "/";
}

export function isInside(path: string, directory: string): boolean {
  return asDirectory(path).startsWith(asDirectory(directory));
}

function withoutTrailingSlashes(path: string): string {
  return path.replace(/\/+$/, "");
}

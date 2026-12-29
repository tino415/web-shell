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

export function expandHome(path: string, home: string): string {
  if (path === "~") return withoutTrailingSlashes(home) || "/";
  if (path.startsWith("~/")) return joinPath(home, path.slice(2));
  return path;
}

export function asDirectory(path: string): string {
  return withoutTrailingSlashes(path) + "/";
}

function withoutTrailingSlashes(path: string): string {
  return path.replace(/\/+$/, "");
}

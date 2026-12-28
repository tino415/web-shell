const key = "web-shell.folders";
const keptPerMachine = 8;

export function recallFolders(targetId: string): string[] {
  return storedFolders().get(targetId) ?? [];
}

export function rememberFolder(targetId: string, path: string): void {
  const stored = storedFolders();
  const others = (stored.get(targetId) ?? []).filter((folder) => folder !== path);
  stored.set(targetId, [path, ...others].slice(0, keptPerMachine));
  localStorage.setItem(key, JSON.stringify(Object.fromEntries(stored)));
}

export function forgetFolders(): void {
  localStorage.removeItem(key);
}

function storedFolders(): Map<string, string[]> {
  const stored = parsed(localStorage.getItem(key));
  if (typeof stored !== "object" || stored === null) return new Map();
  return new Map(Object.entries(stored).filter(hasPaths));
}

function parsed(text: string | null): unknown {
  try {
    return JSON.parse(text ?? "{}");
  } catch {
    return undefined;
  }
}

function hasPaths(machine: [string, unknown]): machine is [string, string[]] {
  const [, paths] = machine;
  return Array.isArray(paths) && paths.every((path) => typeof path === "string");
}

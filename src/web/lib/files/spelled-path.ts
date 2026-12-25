import { quoteWord } from "../../../shared/shell";

export interface Whereabouts {
  directory: string;
  home: string | undefined;
}

export function spellFromSession(path: string, session: Whereabouts): string {
  if (path === session.directory) return ".";
  const inside = withSlash(session.directory);
  if (!path.startsWith(inside)) return spellFromHome(path, session.home);
  const relative = path.slice(inside.length);
  return quoteWord(/^[-~]/.test(relative) ? `./${relative}` : relative);
}

export function spellFromHome(path: string, home: string | undefined): string {
  if (home === undefined || home === "/") return quoteWord(path);
  if (path === home) return "~";
  if (path.startsWith(`${home}/`)) return `~/${quoteWord(path.slice(home.length + 1))}`;
  return quoteWord(path);
}

function withSlash(directory: string): string {
  return directory.endsWith("/") ? directory : `${directory}/`;
}

import { shortPath } from "../../../shared/short-path";

const appName = "web-shell";
const longestFolder = 40;

export function pageTitle(cwd: string | undefined, home: string | undefined): string {
  if (!cwd) return appName;
  return `${shortPath(cwd, home, longestFolder)} · ${appName}`;
}

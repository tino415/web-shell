import { LispError } from "../lisp/contract";
import { splitMachine, withMachine } from "../machine/machine-path";
import { expandHome, joinPath } from "../machine/paths";

export function expandFileName(name: string, directory: string, home: string): string {
  const withHome = expandHome(name, home);
  if (withHome.startsWith("/")) return normalized(withHome);
  return normalized(joinPath(expandHome(directory, home), withHome));
}

function normalized(absolutePath: string): string {
  const { machine, path } = splitMachine(absolutePath);
  const segments: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") segments.pop();
    else segments.push(segment);
  }
  const plain = `/${segments.join("/")}`;
  if (machine === undefined) refusePathThatNamesAMachine(plain);
  return withMachine({ machine, path: plain });
}

function refusePathThatNamesAMachine(path: string): void {
  const { machine } = splitMachine(path);
  if (machine === undefined) return;
  const reason = `${path} is on this machine, but its name reads as a path on ${machine}`;
  throw new LispError("user-error", reason);
}

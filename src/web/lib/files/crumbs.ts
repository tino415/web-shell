export interface Crumb {
  label: string;
  path: string;
}

export function crumbsOf(path: string, home: string | undefined): Crumb[] {
  const start = firstCrumb(path, home);
  const crumbs = [start];
  let folder = start.path;
  for (const name of path.slice(start.path.length).split("/")) {
    if (name === "") continue;
    folder = childOf(folder, name);
    crumbs.push({ label: name, path: folder });
  }
  return crumbs;
}

export function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/")) || "/";
}

export function childOf(folder: string, name: string): string {
  return folder === "/" ? `/${name}` : `${folder}/${name}`;
}

function firstCrumb(path: string, home: string | undefined): Crumb {
  if (home && home !== "/" && (path === home || path.startsWith(`${home}/`))) {
    return { label: "~", path: home };
  }
  return { label: "/", path: "/" };
}

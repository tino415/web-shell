export interface Place {
  label: string;
  path: string;
}

export interface Whence {
  sessionDirectory: string | undefined;
  home: string | undefined;
  visited: string[];
}

export function placesOf({ sessionDirectory, home, visited }: Whence): Place[] {
  const fixed: Place[] = [
    ...(sessionDirectory === undefined
      ? []
      : [{ label: "This session's folder", path: sessionDirectory }]),
    ...(home === undefined ? [] : [{ label: "Home", path: home }]),
    { label: "Root", path: "/" },
  ];
  const others = visited.filter((path) => fixed.every((place) => place.path !== path));
  return [...fixed, ...others.map((path) => ({ label: nameOf(path), path }))];
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

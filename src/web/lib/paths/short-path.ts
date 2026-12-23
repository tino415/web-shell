export function shortPath(path: string, home: string | undefined, maxLength: number): string {
  return shortenMiddle(fromHome(path, home), maxLength);
}

function fromHome(path: string, home: string | undefined): string {
  if (!home || home === "/") return path;
  if (path === home) return "~";
  return path.startsWith(home + "/") ? "~" + path.slice(home.length) : path;
}

function shortenMiddle(path: string, maxLength: number): string {
  if (path.length <= maxLength) return path;
  const parts = path.split("/");
  const head = parts[0] === "" ? "/" + (parts[1] ?? "") : parts[0]!;
  const headCount = parts[0] === "" ? 2 : 1;
  const tail: string[] = [];
  for (let index = parts.length - 1; index >= headCount; index--) {
    const candidate = [parts[index]!, ...tail];
    if (tail.length > 0 && `${head}/…/${candidate.join("/")}`.length > maxLength) break;
    tail.unshift(parts[index]!);
  }
  if (tail.length === 0 || tail.length >= parts.length - headCount) {
    const keep = Math.max(1, maxLength - 1);
    return (
      path.slice(0, Math.ceil(keep / 2)) + "…" + path.slice(path.length - Math.floor(keep / 2))
    );
  }
  const shortened = `${head}/…/${tail.join("/")}`;
  return shortened.length <= maxLength ? shortened : "…/" + tail.at(-1)!;
}

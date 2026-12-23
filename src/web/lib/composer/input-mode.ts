export type InputMode = "tap" | "type";

type MediaQuery = (query: string) => { matches: boolean };

export function defaultInputMode(matchMedia: MediaQuery | undefined): InputMode {
  if (matchMedia === undefined) return "tap";
  const touchFirst = matchMedia("(pointer: coarse)").matches;
  const finePointer = matchMedia("(any-pointer: fine)").matches;
  return finePointer && !touchFirst ? "type" : "tap";
}

export function otherMode(mode: InputMode): InputMode {
  return mode === "tap" ? "type" : "tap";
}

import type { FunctionDescription, Interpreter } from "./contract";

export function shownNameIn(lisp: Pick<Interpreter, "describeFunction">, name: string): string {
  const description = lisp.describeFunction(name);
  return description ? shownNameOf(description) : name;
}

export function shownNameOf({ name, kind }: Pick<FunctionDescription, "name" | "kind">): string {
  return kind === "command" ? nameAsWords(name) : name;
}

export function nameAsWords(name: string): string {
  const words = name.replaceAll("-", " ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

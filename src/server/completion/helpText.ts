export type FlagValue = "none" | "attached" | "optional" | "separate";

export interface HelpFlag {
  name: string;
  value: FlagValue;
  description?: string;
}

export interface HelpPage {
  flags: HelpFlag[];
  subcommands: ReadonlyMap<string, string>;
}

interface Entry {
  indent: number;
  flags: Omit<HelpFlag, "description">[];
  subcommand: string[];
  text: string[];
}

export function parseHelp(output: string): HelpPage {
  const entries: Entry[] = [];
  let open: Entry | null = null;
  for (const line of plainLines(output)) {
    const indent = line.length - line.trimStart().length;
    if (line.trim() === "") {
      open = null;
    } else if (open !== null && indent > open.indent && !isFlagLine(line, indent)) {
      open.text.push(line.trim());
    } else {
      open = entryOf(line, indent);
      if (open !== null) entries.push(open);
    }
  }
  return {
    flags: entries.flatMap(({ flags, text }) =>
      flags.map((flag) => withDescription(flag, firstSentence(text))),
    ),
    subcommands: new Map(
      entries.flatMap(({ subcommand, text }) =>
        subcommand.map((name) => [name, firstSentence(text)] as const),
      ),
    ),
  };
}

const deepestFlagIndent = 12;
const deepestSubcommandIndent = 8;

function plainLines(output: string): string[] {
  return output
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
    .replace(/.\x08/g, "")
    .replace(/\r/g, "")
    .replace(/\t/g, "        ")
    .split("\n");
}

function isFlagLine(line: string, indent: number): boolean {
  return indent > 0 && indent <= deepestFlagIndent && /^-{1,2}[\w?#@]/.test(line.trimStart());
}

function entryOf(line: string, indent: number): Entry | null {
  const [head = "", ...rest] = line.trim().split(/\s{2,}/);
  const text = rest.length === 0 ? [] : [rest.join(" ")];
  if (isFlagLine(line, indent)) {
    const flags = head.split(/,\s*/).flatMap(flagOf);
    return flags.length === 0 ? null : { indent, flags, subcommand: [], text };
  }
  const names = head.split(/,\s*/);
  const isSubcommand =
    indent > 0 &&
    indent <= deepestSubcommandIndent &&
    text.length > 0 &&
    names.every((name) => /^[a-z][\w.:-]*$/.test(name));
  return isSubcommand ? { indent, flags: [], subcommand: names, text } : null;
}

function flagOf(spec: string): Omit<HelpFlag, "description">[] {
  const match = /^(--?[\w?#@][\w.:#@+-]*)(.*)$/.exec(spec);
  if (match === null) return [];
  const [, name = "", rest = ""] = match;
  return [{ name, value: valueOf(rest) }];
}

function valueOf(rest: string): FlagValue {
  if (rest === "") return "none";
  if (rest.startsWith("=")) return "attached";
  if (rest.startsWith("[=")) return "optional";
  return rest.startsWith(" ") ? "separate" : "none";
}

function firstSentence(text: readonly string[]): string {
  const joined = text.join(" ").replace(/\s+/g, " ").trim();
  return joined.split(/(?<=[a-z)][.!?])\s+(?=[A-Z])/)[0] ?? joined;
}

function withDescription(flag: Omit<HelpFlag, "description">, description: string): HelpFlag {
  return description === "" ? flag : { ...flag, description };
}

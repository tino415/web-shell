import { globSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

export interface SshConfigSource {
  file: string;
  home?: string;
}

const maximumIncludeDepth = 16;

export function sshConfigHosts(source: SshConfigSource): string[] {
  const home = source.home ?? homedir();
  const aliases = new Set<string>();
  collectHosts(source.file, { home, aliases, depth: 0, reading: new Set() });
  return [...aliases];
}

interface Collection {
  home: string;
  aliases: Set<string>;
  depth: number;
  reading: Set<string>;
}

function collectHosts(file: string, collection: Collection): void {
  if (collection.depth > maximumIncludeDepth || collection.reading.has(file)) return;
  const text = readableText(file);
  if (text === null) return;
  collection.reading.add(file);
  for (const { keyword, values } of configLines(text)) {
    if (keyword === "host") {
      for (const pattern of values) if (isPlainAlias(pattern)) collection.aliases.add(pattern);
    } else if (keyword === "include") {
      for (const included of values.flatMap((value) => includedFiles(value, collection.home))) {
        collectHosts(included, { ...collection, depth: collection.depth + 1 });
      }
    }
  }
  collection.reading.delete(file);
}

function readableText(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

interface ConfigLine {
  keyword: string;
  values: string[];
}

function configLines(text: string): ConfigLine[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const [keyword = "", rest = ""] = splitKeyword(line);
      return { keyword: keyword.toLowerCase(), values: configValues(rest) };
    });
}

function splitKeyword(line: string): [string, string] {
  const match = /^([^\s=]+)\s*(?:=\s*|\s)(.*)$/.exec(line);
  return match ? [match[1] as string, match[2] as string] : [line, ""];
}

function configValues(rest: string): string[] {
  const values: string[] = [];
  for (const [, quoted, plain = ""] of rest.matchAll(/"([^"]*)"|(\S+)/g)) {
    if (quoted !== undefined) values.push(quoted);
    else if (plain.startsWith("#")) break;
    else values.push(plain);
  }
  return values;
}

function isPlainAlias(pattern: string): boolean {
  return pattern !== "" && !/[*?!]/.test(pattern) && !pattern.startsWith("-");
}

function includedFiles(value: string, home: string): string[] {
  const path = value.startsWith("~/") ? join(home, value.slice(2)) : value;
  const absolute = isAbsolute(path) ? path : join(home, ".ssh", path);
  return globSync(absolute).sort();
}

import { quoteWord } from "../../shared/shell";
import type { Target } from "../target/target";
import { parseHelp, type HelpPage } from "./helpText";
import type { LayerRequest } from "./layer";

export interface HelpSource {
  pageFor(request: LayerRequest, program: string): Promise<HelpPage | null>;
}

export interface CommandFile {
  path: string;
  realPath: string;
  cwd: string;
  home: string;
  fingerprint: string;
}

export interface HelpPagesOptions {
  helpTimeLimitMs?: number;
  resolutionLifetimeMs?: number;
  pageLifetimeMs?: number;
  retryPauseMs?: number;
  now?: () => number;
}

interface KeptPage {
  page: Promise<HelpPage | null>;
  fingerprint: string;
  readAt: number;
}

export class HelpPages implements HelpSource {
  readonly #helpTimeLimitMs: number;
  readonly #resolutionLifetimeMs: number;
  readonly #pageLifetimeMs: number;
  readonly #retryPauseMs: number;
  readonly #now: () => number;
  readonly #pages = new Map<string, KeptPage>();
  readonly #failedAt = new Map<string, number>();
  readonly #resolved = new Map<string, { at: number; file: Promise<CommandFile | null> }>();

  constructor(options: HelpPagesOptions = {}) {
    this.#helpTimeLimitMs = options.helpTimeLimitMs ?? 2_000;
    this.#resolutionLifetimeMs = options.resolutionLifetimeMs ?? 30_000;
    this.#pageLifetimeMs = options.pageLifetimeMs ?? 86_400_000;
    this.#retryPauseMs = options.retryPauseMs ?? 60_000;
    this.#now = options.now ?? Date.now;
  }

  async pageFor(request: LayerRequest, program: string): Promise<HelpPage | null> {
    const file = await this.#commandFile(request, program);
    if (file === null) return null;
    const { target } = request;
    const key = JSON.stringify([target.summary().id, file.path]);
    const kept = this.#keptPage(key, file);
    if (kept !== undefined) return kept.page;
    if (this.#failedRecently(key)) return null;
    if (!mayRunHelpOf(file, target.summary().facts?.home)) return null;
    const page = readHelpPage(target, file.path, this.#helpTimeLimitMs);
    this.#pages.set(key, { page, fingerprint: file.fingerprint, readAt: this.#now() });
    return page.catch(() => {
      if (this.#pages.get(key)?.page === page) this.#pages.delete(key);
      this.#failedAt.set(key, this.#now());
      return null;
    });
  }

  #keptPage(key: string, file: CommandFile): KeptPage | undefined {
    const kept = this.#pages.get(key);
    if (kept === undefined) return undefined;
    const stillCurrent =
      kept.fingerprint === file.fingerprint && this.#now() - kept.readAt < this.#pageLifetimeMs;
    if (stillCurrent) return kept;
    this.#pages.delete(key);
    return undefined;
  }

  #failedRecently(key: string): boolean {
    const failedAt = this.#failedAt.get(key);
    if (failedAt === undefined) return false;
    if (this.#now() - failedAt < this.#retryPauseMs) return true;
    this.#failedAt.delete(key);
    return false;
  }

  #commandFile(request: LayerRequest, program: string): Promise<CommandFile | null> {
    const { target, sessionId, cwd } = request;
    if (cwd === null) return resolveCommandFile(request, program);
    const key = JSON.stringify([target.summary().id, sessionId, cwd, program]);
    this.#forgetOldResolutions();
    const known = this.#resolved.get(key);
    if (known !== undefined) return known.file;
    const file = resolveCommandFile(request, program);
    this.#resolved.set(key, { at: this.#now(), file });
    file.catch(() => this.#resolved.delete(key));
    return file;
  }

  #forgetOldResolutions(): void {
    for (const [key, { at }] of this.#resolved) {
      if (this.#now() - at > this.#resolutionLifetimeMs) this.#resolved.delete(key);
    }
  }
}

export async function resolveCommandFile(
  request: LayerRequest,
  program: string,
): Promise<CommandFile | null> {
  const { target, sessionId, deadline } = request;
  if (program === "") return null;
  const [run, alias] = await Promise.all([
    deadline.race(
      target.capture({
        argv: ["bash", "--noprofile", "--norc", "-c", resolveScript, "web-shell-resolve", program],
        sessionId,
        timeoutMs: Math.min(resolutionTimeLimitMs, deadline.remainingMs()),
        maxBytes: 64_000,
      }),
      null,
    ),
    isSessionAlias(request, program),
  ]);
  if (run === null || run.timedOut || run.exitCode !== 0 || alias) return null;
  const [path = "", realPath = "", cwd = "", home = "", fingerprint = ""] = run.stdout.split("\n");
  return path.startsWith("/") && realPath.startsWith("/")
    ? { path, realPath, cwd, home, fingerprint }
    : null;
}

export function mayRunHelpOf(file: CommandFile, machineHome: string | undefined): boolean {
  const homes = [file.home, machineHome ?? ""].filter((home) => home !== "");
  const places = [file.path, file.realPath];
  return places.every(
    (place) =>
      isInstalledByPackageManager(place) &&
      !homes.some((home) => isWithin(place, home)) &&
      !isWithin(place, file.cwd) &&
      !refusedCommands.has(place.slice(place.lastIndexOf("/") + 1)),
  );
}

const resolutionTimeLimitMs = 1_000;

const resolveScript = [
  'kind=$(type -t -- "$1") && [[ $kind == file ]] || exit 3',
  'path=$(type -P -- "$1") && real=$(readlink -f -- "$path") || exit 3',
  "fingerprint=$(stat -L -c '%Y %s' -- \"$real\" 2>/dev/null || stat -L -f '%m %z' -- \"$real\" 2>/dev/null)",
  'printf "%s\\n" "$path" "$real" "$PWD" "$HOME" "$fingerprint"',
].join("\n");

const directoriesPackageManagersOwn = [
  "/usr/bin",
  "/usr/sbin",
  "/bin",
  "/sbin",
  "/run/current-system/sw/bin",
];

const nixStore = "/nix/store/";

const refusedCommands = new Set([
  "halt",
  "init",
  "kexec",
  "poweroff",
  "reboot",
  "shutdown",
  "telinit",
]);

const helpScript = 'exec "$1" --help 2>&1';

async function readHelpPage(
  target: Target,
  path: string,
  timeLimitMs: number,
): Promise<HelpPage | null> {
  const run = await target.capture({
    argv: ["bash", "--noprofile", "--norc", "-c", helpScript, "web-shell-help", path],
    cwd: "/",
    timeoutMs: timeLimitMs,
    maxBytes: 256_000,
  });
  if (run.timedOut) throw new Error(`${path} --help did not finish in time.`);
  return parseHelp(run.stdout);
}

// A capture runs a program, never a shell builtin, so the session's aliases are
// read through the completion of unalias, which lists them.
async function isSessionAlias(request: LayerRequest, program: string): Promise<boolean> {
  const { target, sessionId, deadline } = request;
  const line = `unalias ${quoteWord(program)}`;
  const answer = await deadline.race(target.bashComplete(sessionId, line, line.length), null);
  return answer === null || answer.words.includes(program);
}

function isInstalledByPackageManager(path: string): boolean {
  if (path.split("/").some((segment) => segment === ".." || segment === ".")) return false;
  if (path.startsWith(nixStore)) return true;
  return directoriesPackageManagersOwn.includes(path.slice(0, path.lastIndexOf("/")));
}

function isWithin(path: string, directory: string): boolean {
  if (directory === "") return false;
  const withSlash = directory.endsWith("/") ? directory : `${directory}/`;
  return path === directory || path.startsWith(withSlash);
}

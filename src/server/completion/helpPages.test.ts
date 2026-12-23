import { describe, expect, test } from "vitest";
import { completionContext } from "../../shared/shell";
import type { CaptureOptions, CapturedRun } from "../target/target";
import { FakeCompletionTarget, noBashAnswer } from "./fakeTarget";
import { HelpPages, mayRunHelpOf, type CommandFile } from "./helpPages";
import { Deadline, type LayerRequest } from "./layer";

const helpText = "  -a, --all   show all\n";

function machine(resolved: string, help = helpText): FakeCompletionTarget {
  const target = new FakeCompletionTarget();
  target.captureAnswer = async (options: CaptureOptions): Promise<CapturedRun> => {
    if (options.argv[5] === "web-shell-resolve") {
      return { exitCode: resolved === "" ? 3 : 0, stdout: resolved, timedOut: false };
    }
    return { exitCode: 0, stdout: help, timedOut: false };
  };
  return target;
}

function requestOn(target: FakeCompletionTarget, line = "tool -"): LayerRequest {
  return {
    target,
    sessionId: "session",
    cwd: target.cwd,
    context: completionContext(line, line.length),
    deadline: new Deadline(1_000),
  };
}

function helpRuns(target: FakeCompletionTarget): CaptureOptions[] {
  return target.captures.filter(({ argv }) => argv[5] === "web-shell-help");
}

const systemTool =
  "/usr/bin/tool\n/usr/bin/tool\n/home/owner/project\n/home/owner\n1700000000 4096\n";

describe("HelpPages", () => {
  test("runs --help of a command in a system directory once, from /, without the session", async () => {
    const target = machine(systemTool);
    const pages = new HelpPages();
    const page = await pages.pageFor(requestOn(target), "tool");
    expect(page?.flags.map(({ name }) => name)).toEqual(["-a", "--all"]);
    await pages.pageFor(requestOn(target), "tool");
    expect(helpRuns(target)).toEqual([
      {
        argv: [
          "bash",
          "--noprofile",
          "--norc",
          "-c",
          'exec "$1" --help 2>&1',
          "web-shell-help",
          "/usr/bin/tool",
        ],
        cwd: "/",
        timeoutMs: 2_000,
        maxBytes: 256_000,
      },
    ]);
  });

  test("resolves the name in the session, as one argument", async () => {
    const target = machine(systemTool);
    await new HelpPages().pageFor(requestOn(target), "to ol;x");
    const [resolution] = target.captures;
    expect(resolution?.argv.slice(5)).toEqual(["web-shell-resolve", "to ol;x"]);
    expect(resolution?.sessionId).toBe("session");
    expect(target.bashLines).toEqual(["unalias 'to ol;x'"]);
  });

  test("never runs what is not a file, or is an alias of the session", async () => {
    const notAFile = machine("");
    expect(await new HelpPages().pageFor(requestOn(notAFile), "tool")).toBeNull();
    expect(helpRuns(notAFile)).toEqual([]);

    const aliased = machine(systemTool);
    aliased.bashAnswer = async () => ({ ...noBashAnswer, words: ["tool", "toolbox"] });
    expect(await new HelpPages().pageFor(requestOn(aliased), "tool")).toBeNull();
    expect(helpRuns(aliased)).toEqual([]);
  });

  test("a failed run is asked again after a pause, not on the next keystroke", async () => {
    const clock = new FakeClock();
    const target = machine(systemTool);
    let failing = true;
    target.captureAnswer = async (options) => {
      if (options.argv[5] === "web-shell-resolve") {
        return { exitCode: 0, stdout: systemTool, timedOut: false };
      }
      if (failing) throw new Error("agent gone");
      return { exitCode: 0, stdout: helpText, timedOut: false };
    };
    const pages = new HelpPages({ now: clock.now });
    expect(await pages.pageFor(requestOn(target), "tool")).toBeNull();
    failing = false;
    expect(await pages.pageFor(requestOn(target), "tool")).toBeNull();
    expect(helpRuns(target)).toHaveLength(1);

    clock.advance(61_000);

    expect(await pages.pageFor(requestOn(target), "tool")).not.toBeNull();
    expect(helpRuns(target)).toHaveLength(2);
  });

  test("a run that timed out is not kept as no help", async () => {
    const clock = new FakeClock();
    const target = machine(systemTool);
    let timesOut = true;
    target.captureAnswer = async (options) => {
      if (options.argv[5] === "web-shell-resolve") {
        return { exitCode: 0, stdout: systemTool, timedOut: false };
      }
      return { exitCode: 0, stdout: timesOut ? "" : helpText, timedOut: timesOut };
    };
    const pages = new HelpPages({ now: clock.now });
    expect(await pages.pageFor(requestOn(target), "tool")).toBeNull();
    timesOut = false;
    expect(await pages.pageFor(requestOn(target), "tool")).toBeNull();

    clock.advance(61_000);

    expect(await pages.pageFor(requestOn(target), "tool")).not.toBeNull();
    expect(helpRuns(target)).toHaveLength(2);
  });

  test("a finished page is kept while the program's file stays the same, for a day", async () => {
    const clock = new FakeClock();
    const target = machine(systemTool);
    const pages = new HelpPages({ now: clock.now });
    await pages.pageFor(requestOn(target), "tool");
    clock.advance(23 * 3_600_000);
    await pages.pageFor(requestOn(target), "tool");
    expect(helpRuns(target)).toHaveLength(1);

    clock.advance(2 * 3_600_000);
    await pages.pageFor(requestOn(target), "tool");

    expect(helpRuns(target)).toHaveLength(2);
  });

  test("a page is read again once the program's file changed", async () => {
    const clock = new FakeClock();
    let resolved = systemTool;
    const target = machine(systemTool);
    target.captureAnswer = async (options) => {
      if (options.argv[5] === "web-shell-resolve") {
        return { exitCode: 0, stdout: resolved, timedOut: false };
      }
      return { exitCode: 0, stdout: helpText, timedOut: false };
    };
    const pages = new HelpPages({ now: clock.now });
    await pages.pageFor(requestOn(target), "tool");
    resolved = systemTool.replace("1700000000 4096", "1700000500 5120");
    clock.advance(31_000);

    await pages.pageFor(requestOn(target), "tool");

    expect(helpRuns(target)).toHaveLength(2);
  });
});

class FakeClock {
  #at = 1_000_000;
  readonly now = (): number => this.#at;

  advance(ms: number): void {
    this.#at += ms;
  }
}

describe("mayRunHelpOf", () => {
  const file = (path: string, realPath = path, cwd = "/home/owner/project"): CommandFile => ({
    path,
    realPath,
    cwd,
    home: "/home/owner",
    fingerprint: "",
  });

  test.each([
    ["/usr/bin/tar", file("/usr/bin/tar")],
    ["/usr/sbin/ip", file("/usr/sbin/ip")],
    ["/bin/ls, a link into /usr/bin", file("/bin/ls", "/usr/bin/ls")],
    ["/sbin/ip", file("/sbin/ip")],
    ["a link through the alternatives", file("/usr/bin/editor", "/usr/bin/vim.basic")],
    ["a link into the store", file("/usr/bin/jq", "/nix/store/x-jq/bin/jq")],
    [
      "the system profile of NixOS",
      file("/run/current-system/sw/bin/jq", "/nix/store/x-jq/bin/jq"),
    ],
    ["a file in the store", file("/nix/store/x-jq/bin/jq")],
  ])("runs %s", (_, command) => {
    expect(mayRunHelpOf(command, "/home/owner")).toBe(true);
  });

  test.each([
    ["a site script in /usr/local/bin", file("/usr/local/bin/tool")],
    ["a program under /opt", file("/opt/app/bin/tool")],
    ["a snap", file("/snap/bin/tool")],
    ["a file under /usr outside its bin folders", file("/usr/lib/tool/run")],
    ["a link from /usr/bin into /usr/local", file("/usr/bin/tool", "/usr/local/bin/tool")],
    ["a link from /usr/bin into /opt", file("/usr/bin/tool", "/opt/app/bin/tool")],
    ["a link from /usr/bin into the home", file("/usr/bin/tool", "/home/owner/src/tool")],
    ["a file under the home", file("/home/owner/.local/bin/tool")],
    ["a link from the home into the system", file("/home/owner/bin/tar", "/usr/bin/tar")],
    [
      "a user profile linking into the store",
      file("/etc/profiles/per-user/owner/bin/jq", "/nix/store/x-jq/bin/jq"),
    ],
    [
      "a path that climbs out of /usr/bin",
      file("/usr/bin/../local/bin/tool", "/usr/local/bin/tool"),
    ],
    ["a file in the current directory", file("/usr/bin/run", "/usr/bin/run", "/usr/bin")],
    ["a file outside the system directories", file("/srv/tools/run")],
    ["a file under the machine's home", { ...file("/nix/store/home/tool"), home: "" }],
    ["reboot", file("/usr/sbin/reboot")],
  ])("refuses %s", (_, command) => {
    expect(mayRunHelpOf(command, "/nix/store/home")).toBe(false);
  });
});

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

const systemTool = "/usr/bin/tool\n/usr/bin/tool\n/home/owner/project\n/home/owner\n";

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

  test("a failed run is asked again, a finished one is kept", async () => {
    const target = machine(systemTool);
    target.captureAnswer = async (options) => {
      if (options.argv[5] === "web-shell-resolve") {
        return { exitCode: 0, stdout: systemTool, timedOut: false };
      }
      throw new Error("agent gone");
    };
    const pages = new HelpPages();
    expect(await pages.pageFor(requestOn(target), "tool")).toBeNull();
    const working = machine(systemTool);
    target.captureAnswer = working.captureAnswer;
    expect(await pages.pageFor(requestOn(target), "tool")).not.toBeNull();
  });
});

describe("mayRunHelpOf", () => {
  const file = (path: string, realPath = path, cwd = "/home/owner/project"): CommandFile => ({
    path,
    realPath,
    cwd,
    home: "/home/owner",
  });

  test.each([
    ["/usr/bin/tar", file("/usr/bin/tar")],
    ["/usr/local/bin/tool", file("/usr/local/bin/tool")],
    [
      "a link into the store",
      file("/etc/profiles/per-user/owner/bin/jq", "/nix/store/x-jq/bin/jq"),
    ],
  ])("runs %s", (_, command) => {
    expect(mayRunHelpOf(command, "/home/owner")).toBe(true);
  });

  test.each([
    ["a file under the home", file("/home/owner/.local/bin/tool")],
    ["a link from the home into the system", file("/home/owner/bin/tar", "/usr/bin/tar")],
    ["a system link to a file in the home", file("/usr/local/bin/tool", "/home/owner/src/tool")],
    ["a file in the current directory", file("/opt/app/run", "/opt/app/run", "/opt/app")],
    [
      "a file under the current directory",
      file("/opt/app/bin/run", "/opt/app/bin/run", "/opt/app"),
    ],
    ["a file outside the system directories", file("/srv/tools/run")],
    ["a file under the machine's home", { ...file("/usr/x/home/tool"), home: "" }],
    ["reboot", file("/usr/sbin/reboot")],
  ])("refuses %s", (_, command) => {
    expect(mayRunHelpOf(command, "/usr/x/home")).toBe(false);
  });
});

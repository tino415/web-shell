import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Candidate, CompletionResult } from "../../shared/completion";
import { createCompleter } from "../completion/engine";
import type { AgentTarget } from "./agentTarget";
import { ControlSockets } from "./controlSockets";
import { createSshTarget } from "./ssh";
import { TemporaryDirectories, freshSession, runBlock } from "./testing";

const testConfig = "/test-ssh/config";
const describeWithTestMachine = existsSync(testConfig) ? describe : describe.skip;
const directories = new TemporaryDirectories();

describeWithTestMachine("the completion engine on the test machine over ssh", () => {
  let target: AgentTarget;
  let session: string;
  let workDirectory: string;

  beforeAll(async () => {
    target = createSshTarget({
      alias: "remote",
      configFile: testConfig,
      controlSockets: new ControlSockets(directories.make()),
    });
    await target.connect();
    session = await freshSession(target);
    const setUp = await runBlock(
      target,
      session,
      [
        'cd "$(mktemp -d)"',
        "git init -q -b main",
        "mkdir sub",
        "touch subway.txt",
        "export ONLY_ON_THE_REMOTE=1",
        "pwd",
      ].join(" && "),
    );
    workDirectory = setUp.output.trim();
  });

  afterAll(async () => {
    await runBlock(target, session, `cd / && rm -rf -- '${workDirectory}'`);
    await target.disconnect();
    directories.removeAll();
  });

  function complete(line: string): Promise<CompletionResult> {
    return createCompleter({}).complete(target, session, { line, cursor: line.length });
  }

  function byInsertText(result: CompletionResult): Record<string, Candidate> {
    return Object.fromEntries(
      result.candidates.map((candidate) => [candidate.insertText, candidate]),
    );
  }

  it("gives git subcommands from the machine's bash-completion", async () => {
    expect(byInsertText(await complete("git ch"))).toMatchObject({
      checkout: { kind: "subcommand", source: "bash-completion" },
      "cherry-pick": { kind: "subcommand" },
    });
  });

  it("gives the files and directories of the session's remote directory", async () => {
    const result = await complete("cat su");
    expect(result.candidates.map(({ insertText, kind }) => [insertText, kind])).toEqual([
      ["sub/", "directory"],
      ["subway.txt", "file"],
    ]);
  });

  it("gives the variables of the remote session", async () => {
    expect(byInsertText(await complete("echo $ONLY_ON"))["$ONLY_ON_THE_REMOTE"]).toMatchObject({
      kind: "variable",
    });
    expect(byInsertText(await complete("echo $HO"))["$HOME"]).toMatchObject({
      kind: "variable",
    });
  });
});

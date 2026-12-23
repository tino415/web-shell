import { expect, test } from "vitest";
import type { HistoryEntry } from "../../shared/protocol";
import { MemoryHistory } from "../session/fake-target";
import { historyRanking } from "./historyRanking";

function ran(line: string, targetId = "local"): HistoryEntry {
  return { line, cwd: "/", targetId, ranAt: 0, exitCode: 0 };
}

test("every command of a line counts, per target", async () => {
  const history = new MemoryHistory();
  for (const entry of [
    ran("git status"),
    ran("git log | less"),
    ran("FOO=1 'make' all && make install"),
    ran("ls", "other"),
  ]) {
    await history.append(entry);
  }
  const ranking = historyRanking(history);

  expect(await ranking.timesRun("local")).toEqual(
    new Map([
      ["make", 2],
      ["git", 2],
      ["less", 1],
    ]),
  );
  expect(await ranking.timesRun("other")).toEqual(new Map([["ls", 1]]));
  expect(await ranking.timesRun("unknown")).toEqual(new Map());
});

test("the counts are read again once they are older than their lifetime", async () => {
  const history = new MemoryHistory();
  let now = 0;
  const ranking = historyRanking(history, { lifetimeMs: 1_000, now: () => now });
  await history.append(ran("ls"));
  expect(await ranking.timesRun("local")).toEqual(new Map([["ls", 1]]));

  await history.append(ran("ls -l"));
  now = 500;
  expect(await ranking.timesRun("local")).toEqual(new Map([["ls", 1]]));
  now = 1_001;
  expect(await ranking.timesRun("local")).toEqual(new Map([["ls", 2]]));
});

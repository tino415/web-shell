import { describe, expect, it, vi } from "vitest";
import type { WhereNow } from "../text/file-commands";
import { filesOnTargets } from "./files-on-targets";

const moved: WhereNow = async (path) => ({ path: path.replace("/srv/old", "/srv/new") });

function setup() {
  let followed: WhereNow | undefined;
  const openFilesAt = vi.fn(async () => []);
  const whileChangingOnDisk = vi.fn(
    async (_: readonly string[], change: () => Promise<WhereNow>) => {
      followed = await change();
    },
  );
  const files = filesOnTargets({
    nameOf: (targetId, path) =>
      targetId === "gone" || path === "/nameless" ? undefined : `/${targetId}:${path}`,
    openFilesAt,
    whileChangingOnDisk,
  });
  return { files, openFilesAt, whileChangingOnDisk, whereNow: (name: string) => followed!(name) };
}

describe("the open files of a machine", () => {
  it("are asked for by the name the editor gives them", async () => {
    const { files, openFilesAt } = setup();
    await files.openAt("far", "/srv/old");
    expect(openFilesAt).toHaveBeenCalledWith("/far:/srv/old");
  });

  it("move on the machine they are on", async () => {
    const { files, whileChangingOnDisk, whereNow } = setup();
    await files.whileChanging("far", ["/srv/old"], async () => moved);
    expect(whileChangingOnDisk.mock.calls[0]![0]).toEqual(["/far:/srv/old"]);
    expect(await whereNow("/far:/srv/old/a.txt")).toEqual({ path: "/far:/srv/new/a.txt" });
  });

  it("are held for every path that the editor has a name for", async () => {
    const { files, whileChangingOnDisk } = setup();
    await files.whileChanging("far", ["/srv/old", "/nameless", "/srv/b"], async () => moved);
    expect(whileChangingOnDisk.mock.calls[0]![0]).toEqual(["/far:/srv/old", "/far:/srv/b"]);
  });

  it("go when the change took their file", async () => {
    const { files, whereNow } = setup();
    await files.whileChanging("far", ["/srv/old"], async () => async () => "gone");
    expect(await whereNow("/far:/srv/old/a.txt")).toBe("gone");
  });

  it("are none when the editor has no name for them, and the change still runs", async () => {
    const { files, openFilesAt, whileChangingOnDisk } = setup();
    const change = vi.fn(async () => moved);
    expect(await files.openAt("gone", "/srv/old")).toEqual([]);
    await files.whileChanging("gone", ["/srv/old"], change);
    expect(change).toHaveBeenCalledTimes(1);
    expect(openFilesAt).not.toHaveBeenCalled();
    expect(whileChangingOnDisk).not.toHaveBeenCalled();
  });
});

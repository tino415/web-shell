import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BrowsedEntry, EntryKind } from "../../../shared/files";
import type { TargetSummary } from "../../../shared/machine";
import { Connection } from "../connection/connection";
import { FakeSockets, type FakeSocket } from "../connection/fake-socket";
import type { Editor } from "../kernel/contract";
import { createEditor } from "../kernel/start";
import { minibufferOpens, settle } from "../kernel/test-support";
import { MachineError } from "../machine/client";
import { socketMachine } from "../machine/socket-machine";
import { createFakeMachine, refuse, type FakeMachine } from "../text/fake-machine";
import { fileNameCompletion, fileNameReader } from "./file-name-reader";

const home = "/home/user";

const folders: Record<string, BrowsedEntry[]> = {
  "/": [named("etc", "directory"), named("nas:", "directory"), named("nas:x")],
  [home]: [
    named("notes.txt"),
    named("srv", "directory"),
    named(".profile"),
    named("big.bin"),
    named("src", "directory"),
  ],
  [`${home}/src`]: [named("readme.md"), named("app", "directory")],
  "/etc": [named("hosts")],
  "/srv/app": [named("~", "directory"), named("a.txt")],
  "/old": [named("caf\uFFFD.txt"), named("cafe.txt"), named("a\nb", "directory")],
  "/nas:/": [named("volume1", "directory")],
  "/nas:/etc": [named("exports"), named("hosts")],
};

function named(name: string, kind: EntryKind = "file"): BrowsedEntry {
  return { name, kind, isLink: false, size: null, modifiedAt: null };
}

function machineWithFolders(): FakeMachine {
  const fake = createFakeMachine();
  fake.answer("/api/machine", () => ({ home, user: "user", host: "box" }));
  fake.answer("/api/files/list", (request) => {
    const { path } = request as { path: string };
    const entries = folders[path];
    if (!entries) throw new MachineError("not-found", `Not read: ${path} does not exist`);
    return { path, entries };
  });
  return fake;
}

function foldersAskedOf({ calls }: FakeMachine): string[] {
  return calls
    .filter(({ path }) => path === "/api/files/list")
    .map(({ request }) => (request as { path: string }).path);
}

describe("file name completion", () => {
  let fake: FakeMachine;
  let complete: ReturnType<typeof fileNameCompletion>;

  beforeEach(() => {
    fake = machineWithFolders();
    complete = fileNameCompletion(fake.machine, `${home}/src`);
  });

  async function valuesFor(input: string): Promise<string[]> {
    return (await complete(input)).map((candidate) => candidate.value);
  }

  it("lists the home folder for ~/, folders first, a folder going on", async () => {
    expect(await complete("~/")).toEqual([
      { value: "~/src/", label: "src/", continues: true },
      { value: "~/srv/", label: "srv/", continues: true },
      { value: "~/big.bin", label: "big.bin" },
      { value: "~/notes.txt", label: "notes.txt" },
    ]);
  });

  it("completes on the last segment", async () => {
    expect(await valuesFor("~/sr")).toEqual(["~/src/", "~/srv/"]);
  });

  it("offers dotfiles once the segment starts with a dot", async () => {
    expect(await valuesFor("~/.")).toEqual(["~/.profile"]);
  });

  it("lists an absolute folder", async () => {
    expect(await complete("/etc/")).toEqual([{ value: "/etc/hosts", label: "hosts" }]);
  });

  it("lists a folder of the machine in front of the path", async () => {
    expect(await valuesFor("/nas:/")).toEqual(["/nas:/volume1/"]);
    expect(await valuesFor("/nas:/etc/ex")).toEqual(["/nas:/etc/exports"]);
    expect(foldersAskedOf(fake)).toEqual(["/nas:/", "/nas:/etc"]);
  });

  it("leaves out a name that would read as another machine", async () => {
    expect(await valuesFor("/")).toEqual(["/etc/", "/nas:x"]);
  });

  it("reads a relative input from the base folder", async () => {
    expect(await valuesFor("re")).toEqual(["readme.md"]);
  });

  it("gives no candidates when the listing fails", async () => {
    expect(await complete("/nowhere/")).toEqual([]);
    expect(await complete("/./nas:/")).toEqual([]);
  });

  it("asks for a folder once while the input stays in it, and again after leaving it", async () => {
    await complete("~/");
    await complete("~/s");
    await complete("~/sr");
    expect(foldersAskedOf(fake)).toEqual([home]);
    await complete("~/src/");
    await complete("~/s");
    expect(foldersAskedOf(fake)).toEqual([home, `${home}/src`, home]);
  });

  it("asks once for a folder written in two ways", async () => {
    await complete("~/src/");
    expect(await valuesFor("re")).toEqual(["readme.md"]);
    expect(foldersAskedOf(fake)).toEqual([`${home}/src`]);
  });

  it("asks once for a folder that cannot be read", async () => {
    await complete("/nowhere/");
    await complete("/nowhere/a");
    expect(foldersAskedOf(fake)).toEqual(["/nowhere"]);
  });

  it("leaves out a name that would read as the home folder", async () => {
    complete = fileNameCompletion(fake.machine, "/srv/app");
    expect(await valuesFor("")).toEqual(["a.txt"]);
    expect(await valuesFor("/srv/app/")).toEqual(["/srv/app/~/", "/srv/app/a.txt"]);
  });

  it("leaves out a name the input cannot hold: not UTF-8, or over two lines", async () => {
    expect(await valuesFor("/old/")).toEqual(["/old/cafe.txt"]);
  });

  it.each([
    ["unreachable", "The server cannot be reached."],
    ["not-connected", "Not read: nas is not connected"],
    ["failed", "the server did not answer in time"],
  ] as const)("asks again for a folder at the next letter after %s", async (code, message) => {
    fake = createFakeMachine();
    fake.answer("/api/files/list", refuse(code, message));
    fake.answer("/api/files/list", () => ({ path: "/etc", entries: folders["/etc"] }));
    complete = fileNameCompletion(fake.machine, "/");
    expect(await valuesFor("/etc/")).toEqual([]);
    expect(await valuesFor("/etc/h")).toEqual(["/etc/hosts"]);
  });
});

describe("file name reader", () => {
  let editor: Editor;

  beforeEach(() => {
    editor = createEditor();
    editor.registerParameterReader(
      "file",
      fileNameReader(machineWithFolders().machine, () => home),
    );
  });

  function showBufferIn(directory: string): void {
    editor.show(
      editor.createBuffer({ kind: "test", name: "b", mode: "text-mode", content: null, directory }),
    );
  }

  async function reading(prompt?: string) {
    const answer = editor.readParameter({ name: "path", kind: "file", prompt });
    await minibufferOpens(editor);
    await settle();
    return { answer };
  }

  it("opens with the current buffer's folder and joins a relative answer to it", async () => {
    showBufferIn(`${home}/src`);
    const { answer } = await reading("Find file: ");
    expect(editor.minibuffer.active).toMatchObject({ prompt: "Find file: ", input: "~/src/" });
    expect(editor.minibuffer.active?.candidates.map(({ label }) => label)).toEqual([
      "app/",
      "readme.md",
    ]);
    editor.minibuffer.setInput("../notes.txt");
    editor.minibuffer.accept();
    expect(await answer).toBe(`${home}/src/../notes.txt`);
  });

  it.each(["/etc/hosts", "~/notes.txt", "/nas:/etc/hosts", "~"])(
    "answers %s as it was typed",
    async (typed) => {
      showBufferIn(`${home}/src`);
      const { answer } = await reading();
      editor.minibuffer.setInput(typed);
      editor.minibuffer.accept();
      expect(await answer).toBe(typed);
    },
  );

  it("answers an optional file with nothing once the input is cleared", async () => {
    showBufferIn(`${home}/src`);
    const answers = ["", `${home}/src/`];
    for (const [index, optional] of [true, false].entries()) {
      const answer = editor.readParameter({ name: "path", kind: "file", optional });
      await minibufferOpens(editor);
      editor.minibuffer.setInput("");
      editor.minibuffer.accept();
      expect(await answer).toBe(answers[index]);
    }
  });

  it("starts from ~/ with no buffer open, and two taps answer with a file in a folder", async () => {
    const { answer } = await reading();
    expect(editor.minibuffer.active).toMatchObject({ prompt: "Path: ", input: "~/" });
    editor.minibuffer.pick(editor.minibuffer.active!.candidates[0]!);
    await settle();
    editor.minibuffer.pick(editor.minibuffer.active!.candidates[1]!);
    expect(await answer).toBe("~/src/readme.md");
  });

  it.each([
    ["/etc", "/etc/"],
    ["/nas:/etc", "/nas:/etc/"],
    ["/nas:/home/user", "/nas:/home/user/"],
  ])("writes the folder %s, which is not in home, as %s", async (directory, input) => {
    showBufferIn(directory);
    await reading();
    expect(editor.minibuffer.active?.input).toBe(input);
  });

  it("opens at once while the home folder is not known", async () => {
    editor.registerParameterReader(
      "file",
      fileNameReader(createFakeMachine().machine, () => undefined),
    );
    showBufferIn(`${home}/src`);
    await reading();
    expect(editor.minibuffer.active?.input).toBe("/home/user/src/");
  });
});

describe("the requests of a file name", () => {
  const nas: TargetSummary = { id: "ssh:nas", kind: "ssh", label: "nas", status: "connected" };
  let connection: Connection;
  let socket: FakeSocket;

  beforeEach(() => {
    const sockets = new FakeSockets();
    connection = new Connection({
      url: "ws://shell/ws",
      openSocket: sockets.openSocket,
      isLoggedIn: async () => true,
    });
    connection.start();
    socket = sockets.latest();
    socket.open();
  });

  afterEach(() => connection.stop());

  it("are one `browse` for ten letters typed in one folder", async () => {
    const editor = createEditor();
    const machine = socketMachine({ connection, targets: () => [nas] });
    editor.registerParameterReader(
      "file",
      fileNameReader(machine, () => home),
    );
    editor.show(
      editor.createBuffer({
        kind: "test",
        name: "b",
        mode: "text-mode",
        content: null,
        directory: "/nas:/etc",
      }),
    );
    void editor.readParameter({ name: "path", kind: "file" });
    await minibufferOpens(editor);
    await settle();
    const asked = socket.lastSent() as { requestId: string };
    for (const length of [1, 2, 3, 4, 5]) typed("resolvconf".slice(0, length));
    socket.receive({
      type: "browsed",
      requestId: asked.requestId,
      reading: { opened: true, entries: [named("resolvconf.conf"), named("rc")], truncated: false },
    });
    await settle();
    for (const length of [6, 7, 8, 9, 10]) typed("resolvconf".slice(0, length));
    await settle();
    expect(socket.sent).toEqual([
      { type: "browse", requestId: asked.requestId, targetId: "ssh:nas", path: "/etc" },
    ]);
    expect(editor.minibuffer.active?.candidates).toEqual([
      { value: "/nas:/etc/resolvconf.conf", label: "resolvconf.conf" },
    ]);

    function typed(letters: string): void {
      editor.minibuffer.setInput(`/nas:/etc/${letters}`);
    }
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { box, FakeShell, far, sessionOn } from "./fake-shell";

const onTextSize = vi.fn();
const onSlideList = vi.fn();
const onLogOut = vi.fn(async () => undefined);

let fake: FakeShell;

beforeEach(async () => {
  vi.clearAllMocks();
  fake = await FakeShell.with([sessionOn(box, "s1")], { onTextSize, onSlideList, onLogOut });
});

afterEach(() => fake.stop());

describe("the shell command", () => {
  it("asks for the machine and shows the session it opened there", async () => {
    const running = fake.editor.runCommand("shell");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.prompt).toBe("New session on: ");
    fake.editor.minibuffer.pick({ value: "far" });
    await fake.settle();

    const { requestId, targetId } = fake.asked("createSession");
    expect(targetId).toBe("ssh:far");
    await fake.receive({ type: "sessionCreated", requestId, session: sessionOn(far, "s2") });
    const attach = fake.asked("attachSession");
    await fake.receive({
      type: "sessionAttached",
      requestId: attach.requestId,
      session: sessionOn(far, "s2"),
      blocks: [],
    });
    await running;
    expect(fake.shown).toBe("*shell* far");
  });

  it("tells two machines of one label apart", async () => {
    fake.stop();
    const alias = { ...far, id: "ssh:box", label: "box" };
    fake = await FakeShell.with([sessionOn(box, "s1")], { targets: [box, alias] });
    void fake.editor.runCommand("shell");
    await fake.settle();
    const candidates = fake.editor.minibuffer.active!.candidates;
    expect(candidates.map(({ label, detail }) => [label, detail])).toEqual([
      ["box", "local · Connected"],
      ["box", "ssh:box · Connected"],
    ]);
    fake.editor.minibuffer.pick(candidates[1]!);
    await fake.settle();
    expect(fake.asked("createSession")).toMatchObject({ targetId: "ssh:box" });
  });

  it("tells a machine apart from the one whose id is its name", async () => {
    fake.stop();
    const alias = { ...far, id: "ssh:local", label: "local" };
    fake = await FakeShell.with([sessionOn(box, "s1")], { targets: [box, alias] });
    void fake.editor.runCommand("shell");
    await fake.settle();
    const named = fake.editor.minibuffer.active!.candidates.find(({ label }) => label === "local");
    fake.editor.minibuffer.pick(named!);
    await fake.settle();
    expect(fake.asked("createSession")).toMatchObject({ targetId: "ssh:local" });
  });

  it("leaves the user on the list opened while the machine connects", async () => {
    const running = fake.editor.runCommand("shell", ["ssh:far"]);
    await fake.settle();
    await fake.editor.runCommand("view-messages");
    await fake.settle();
    const { requestId } = fake.asked("createSession");
    fake.receive({ type: "sessionCreated", requestId, session: sessionOn(far, "s2") });
    await fake.settle();
    const attach = fake.asked("attachSession");
    await fake.receive({
      type: "sessionAttached",
      requestId: attach.requestId,
      session: sessionOn(far, "s2"),
      blocks: [],
    });
    await running;
    expect(fake.shown).toBe("*Messages*");
  });

  it("says why a session did not start", async () => {
    const running = fake.editor.runCommand("shell", ["ssh:far"]);
    await fake.settle();
    await fake.refuse("createSession", "no route");
    await running;
    expect(fake.editor.echo).toContain("Could not start a session on far: no route");
  });

  it("names the machine it does not know", async () => {
    await fake.editor.runCommand("shell", ["nowhere"]);
    expect(fake.editor.echo).toContain("No machine named nowhere");
  });
});

describe("the settings as commands", () => {
  it("passes on a size and a list it knows", async () => {
    await fake.editor.runCommand("set-text-size", [14]);
    await fake.editor.runCommand("set-slide-list", ["fits"]);
    await fake.editor.runCommand("log-out");
    expect(onTextSize).toHaveBeenCalledWith(14);
    expect(onSlideList).toHaveBeenCalledWith("fits");
    expect(onLogOut).toHaveBeenCalledOnce();
  });

  it("refuses a size there is not", async () => {
    await fake.editor.runCommand("set-text-size", [99]);
    expect(onTextSize).not.toHaveBeenCalled();
    expect(fake.editor.echo).toContain("No text size 99");
  });
});

describe("C-x k in a session", () => {
  async function pressCtrlXK() {
    fake.editor.keys.pressFromKeyboard("C-x");
    fake.editor.keys.pressFromKeyboard("k");
    await fake.settle();
  }

  async function listBlocks() {
    const { requestId } = fake.asked("attachSession");
    const session = sessionOn(box, "s1");
    await fake.receive({ type: "sessionAttached", requestId, session, blocks: [] });
  }

  it("closes the session", async () => {
    await listBlocks();
    await pressCtrlXK();
    expect(fake.asked("closeSession")).toMatchObject({ sessionId: "s1" });
  });

  it("asks first when it is not known yet what runs in it", async () => {
    await pressCtrlXK();
    expect(fake.editor.minibuffer.active?.prompt).toContain(
      "The session is still loading; close it anyway?",
    );
    expect(() => fake.asked("closeSession")).toThrow();
  });

  it("asks first when a program runs in it", async () => {
    await listBlocks();
    await fake.receive({
      type: "blockStarted",
      block: {
        id: "b1",
        sessionId: "s1",
        line: "make",
        cwd: "/home/me",
        startedAt: 1,
        size: { cols: 80, rows: 24 },
        state: { status: "running" },
      },
    });
    await pressCtrlXK();
    expect(fake.editor.minibuffer.active?.prompt).toContain(
      "A program is running; close the session anyway?",
    );
    expect(() => fake.asked("closeSession")).toThrow();
  });
});

describe("the keys of a session's buffer", () => {
  it("leaves every plain key to the command line", () => {
    for (const key of ["a", "RET", "TAB", "<up>", "C-a", "C-r"]) {
      expect(fake.editor.keys.pressFromKeyboard(key), key).not.toBe("handled");
    }
  });

  it("says that a chord typed after the row's Ctrl does nothing", () => {
    fake.editor.keys.toggleSticky("control");
    expect(fake.editor.keys.offerTypedText("q")).toBe(true);
    expect(fake.editor.echo).toBe("C-q is undefined");
  });

  it("opens the frame's keys after C-x", async () => {
    expect(fake.editor.keys.pressFromKeyboard("C-x")).toBe("handled");
    expect(fake.editor.keys.pending).toEqual(["C-x"]);
    fake.editor.keys.pressFromKeyboard("b");
    await fake.settle();
    expect(fake.editor.minibuffer.active).toBeDefined();
  });

  it("offers ESC, C-x, a command and a buffer in the row", () => {
    expect(fake.editor.touchRow.map(({ label }) => label)).toEqual([
      "ESC",
      "C-x",
      "Command",
      "Buffer",
    ]);
  });
});

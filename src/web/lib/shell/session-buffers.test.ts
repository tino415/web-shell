import { afterEach, describe, expect, it } from "vitest";
import type { SessionSummary } from "../../../shared/protocol";
import { box, FakeShell, far, sessionOn } from "./fake-shell";

let fake: FakeShell;

async function startWith(...sessions: SessionSummary[]) {
  fake = await FakeShell.with(sessions);
}

afterEach(() => fake.stop());

describe("the names of the sessions' buffers", () => {
  it("names a session after its machine", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    expect(fake.bufferNames.toSorted()).toEqual(["*shell* box", "*shell* far"]);
  });

  it("puts the folder after the name of a second session on one machine", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(box, "s2", { cwd: "/srv" }));
    expect(fake.buffers.bufferOf("s1")?.name).toBe("*shell* box");
    expect(fake.buffers.bufferOf("s2")?.name).toBe("*shell* box /srv");
  });

  it("numbers the sessions that are in one folder", async () => {
    const inSrv = { cwd: "/srv" };
    await startWith(sessionOn(box, "s1"), sessionOn(box, "s2", inSrv), sessionOn(box, "s3", inSrv));
    expect(fake.buffers.bufferOf("s3")?.name).toBe("*shell* box /srv<2>");
  });

  it("follows the session to another folder", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(box, "s2", { cwd: "/srv" }));
    await fake.receive({
      type: "sessionChanged",
      session: sessionOn(box, "s2", { cwd: "/etc" }),
    });
    expect(fake.buffers.bufferOf("s2")).toMatchObject({
      name: "*shell* box /etc",
      directory: "/etc",
    });
  });
});

describe("the folder of a session's buffer", () => {
  it("is the session's folder on the server's machine", async () => {
    await startWith(sessionOn(box, "s1", { cwd: "/srv" }));
    expect(fake.buffers.bufferOf("s1")?.directory).toBe("/srv");
  });

  it("carries the machine in front on another one", async () => {
    await startWith(sessionOn(far, "s1", { cwd: "/srv" }));
    expect(fake.buffers.bufferOf("s1")?.directory).toBe("/far:/srv");
  });
});

describe("the names while a buffer is read", () => {
  it("stay as listed, so that the one picked is the one shown", async () => {
    const inFolder = (id: string, cwd: string) => sessionOn(box, id, { cwd });
    await startWith(inFolder("s1", "/a"), inFolder("s2", "/b"), inFolder("s3", "/c"));
    await fake.settle();
    const running = fake.editor.runCommand("switch-to-buffer");
    await fake.settle();
    const second = fake.editor.minibuffer.active!.candidates.find(({ value }) =>
      value.endsWith("/b"),
    );
    await fake.receive({ type: "sessionClosed", sessionId: "s1" });
    fake.editor.minibuffer.pick(second!);
    await running;
    await fake.settle();
    expect(fake.shell.sessionId).toBe("s2");
    expect(fake.shown).toBe("*shell* box");
  });
});

describe("the buffer on screen and the open session", () => {
  it("shows the remembered session once the list arrives", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    expect(fake.shown).toBe("*shell* box");
    expect(fake.shell.awaitedSessionId).toBeUndefined();
  });

  it("shows nothing when no session is remembered", async () => {
    fake = await FakeShell.with([sessionOn(box, "s1")], { remembered: "none" });
    await fake.settle();
    expect(fake.shown).toBeUndefined();
    expect(fake.bufferNames).toEqual(["*shell* box"]);
    expect(fake.shell.sessionId).toBeUndefined();
  });

  it("leaves the screen as it is when a session is opened on another device", async () => {
    fake = await FakeShell.with([], { remembered: "none" });
    await fake.receive({ type: "sessionChanged", session: sessionOn(box, "s1") });
    await fake.settle();
    expect(fake.bufferNames).toEqual(["*shell* box"]);
    expect(fake.shown).toBeUndefined();
  });

  it("opens the session of the buffer switched to", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    fake.editor.show(fake.buffers.bufferOf("s2")!);
    await fake.settle();
    expect(fake.shell.sessionId).toBe("s2");
    expect(fake.asked("attachSession")).toMatchObject({ sessionId: "s2" });
  });

  it("shows the buffer of a session opened elsewhere in the app", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    void fake.shell.openSession("s2");
    await fake.settle();
    expect(fake.shown).toBe("*shell* far");
  });

  it("leaves a list on screen when its session closes behind it", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    await fake.editor.runCommand("show-buffers");
    const list = fake.shown;
    await fake.receive({ type: "sessionClosed", sessionId: "s1" });
    await fake.settle();
    expect(fake.shell.sessionId).toBeUndefined();
    expect(fake.shown).toBe(list);
  });

  it("opens the next session shown when the one on screen closes", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    await fake.receive({ type: "sessionClosed", sessionId: "s1" });
    await fake.settle();
    expect(fake.bufferNames).toEqual(["*shell* far"]);
    expect(fake.shown).toBe("*shell* far");
    expect(fake.shell.sessionId).toBe("s2");
  });

  it("shows nothing and starts nothing when the last session closes", async () => {
    await startWith(sessionOn(box, "s1"));
    await fake.receive({ type: "sessionClosed", sessionId: "s1" });
    await fake.settle();
    expect(fake.shown).toBeUndefined();
    expect(() => fake.asked("createSession")).toThrow();
  });
});

describe("a session that ends", () => {
  it("is named when this page did not close it", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    await fake.receive({ type: "sessionClosed", sessionId: "s2" });
    expect(fake.editor.echo).toBe("The shell on far has ended.");
  });

  it("is not named when it was closed here", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    fake.editor.kill(fake.buffers.bufferOf("s2")!);
    await fake.settle();
    await fake.receive({ type: "sessionClosed", sessionId: "s2" });
    expect(fake.editor.messages).toEqual([]);
  });
});

describe("the session remembered for the next page", () => {
  it("is the one shown by choice, and none beside another buffer", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    fake.editor.show(fake.buffers.bufferOf("s2")!);
    await fake.settle();
    expect(fake.memory.recall()).toBe("s2");
    await fake.editor.runCommand("show-messages");
    await fake.settle();
    expect(fake.memory.recall()).toBeUndefined();
  });

  it("is the tapped one once it is shown", async () => {
    fake.stop();
    fake = await FakeShell.with([sessionOn(box, "s1"), sessionOn(far, "s2")], { tapped: "s2" });
    await fake.settle();
    expect(fake.shown).toBe("*shell* far");
    expect(fake.memory.recall()).toBe("s2");
  });

  it("is not written when the remembered session comes back", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    await fake.settle();
    expect(fake.shown).toBe("*shell* box");
    expect(fake.memory.written).toEqual([]);
  });

  it("is a session just started from an empty screen", async () => {
    fake = await FakeShell.with([], { remembered: "none" });
    void fake.shell.startSession("local");
    const { requestId } = fake.asked("createSession");
    await fake.receive({ type: "sessionCreated", requestId, session: sessionOn(box, "s1") });
    await fake.settle();
    expect(fake.shown).toBe("*shell* box");
    expect(fake.memory.recall()).toBe("s1");
  });

  it("is forgotten when the one on screen is closed here", async () => {
    await startWith(sessionOn(box, "s1"));
    fake.editor.kill(fake.buffers.bufferOf("s1")!);
    await fake.settle();
    expect(fake.memory.recall()).toBeUndefined();
  });

  it("stays as another tab wrote it when a list of sessions arrives", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    fake.memory.remember("s9");
    await fake.receive({ type: "sessionClosed", sessionId: "s1" });
    await fake.settle();
    expect(fake.shown).toBe("*shell* far");
    expect(fake.memory.recall()).toBe("s9");
  });
});

describe("a row of the lists", () => {
  it("opens no session from the row of a closed one", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    await fake.editor.runCommand("show-buffers");
    const closed = fake.buffers.bufferOf("s2")!;
    await fake.receive({ type: "sessionClosed", sessionId: "s2" });
    fake.editor.show(closed);
    await fake.settle();
    expect(fake.shell.sessionId).toBe("s1");
    expect(fake.shown).toBe("*shell* box");
    expect(fake.bufferNames).toEqual(["*shell* box"]);
    expect(fake.editor.echo).toBe("The session of *shell* far is closed");
  });
});

describe("killing a session's buffer", () => {
  it("closes the session and shows the other one", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    const { requestId } = fake.asked("attachSession");
    const session = sessionOn(box, "s1");
    await fake.receive({ type: "sessionAttached", requestId, session, blocks: [] });
    void fake.editor.runCommand("close-buffer", [fake.buffers.bufferOf("s1")!]);
    await fake.settle();
    expect(fake.asked("closeSession")).toMatchObject({ sessionId: "s1" });
    expect(fake.bufferNames).toEqual(["*shell* far"]);
    expect(fake.shell.sessionId).toBe("s2");
  });

  it("brings the buffer back when the session could not be closed", async () => {
    await startWith(sessionOn(box, "s1"), sessionOn(far, "s2"));
    fake.editor.kill(fake.buffers.bufferOf("s2")!);
    await fake.settle();
    expect(fake.bufferNames).toEqual(["*shell* box"]);
    await fake.refuse("closeSession", "busy");
    expect(fake.bufferNames.toSorted()).toEqual(["*shell* box", "*shell* far"]);
    expect(fake.shell.notice).toBe("Could not close the session: busy.");
    expect(fake.shown).toBe("*shell* box");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { FilesOnAFakeDisk } from "../files/files-on-a-fake-disk";
import { keepBuffersWhenPageLeaves, SavedBuffers } from "./saved-buffers";

const session = { buffers: [{ kind: "text", saved: { path: "/notes" } }], current: 0 };
const nothing = { buffers: [], current: -1 };

beforeEach(() => localStorage.clear());

describe("the saved buffers", () => {
  it("come back as they were saved", () => {
    const saved = new SavedBuffers();
    saved.load();
    saved.save(session);
    expect(new SavedBuffers().load()).toEqual(session);
  });

  it("are nothing before the first save", () => {
    expect(new SavedBuffers().load()).toBeUndefined();
  });

  it("are not written over before they were read", () => {
    const before = new SavedBuffers();
    before.load();
    before.save(session);

    const after = new SavedBuffers();
    after.save(nothing);

    expect(after.load()).toEqual(session);
  });

  it("are gone once dropped, and a later save does not bring them back", () => {
    const saved = new SavedBuffers();
    saved.load();
    saved.save(session);
    saved.drop();
    saved.save(session);
    expect(new SavedBuffers().load()).toBeUndefined();
  });

  it("show nothing over what the user already uses", () => {
    const before = new SavedBuffers();
    before.load();
    before.save(session);

    const after = new SavedBuffers();
    const loaded = after.load();
    after.stayOnWhatIsShown();
    expect(loaded).toEqual({ ...session, current: -1 });

    const used = new SavedBuffers();
    used.stayOnWhatIsShown();
    expect(used.load()).toEqual({ ...session, current: -1 });
  });

  it("bring a buffer on screen unless none was, or another one is", () => {
    expect(new SavedBuffers().bringOneOnScreen()).toBe(false);
    const saved = new SavedBuffers();
    saved.load();
    saved.save({ ...session, current: -1 });
    expect(new SavedBuffers().bringOneOnScreen()).toBe(false);
    saved.save(session);
    expect(new SavedBuffers().bringOneOnScreen()).toBe(true);
    const used = new SavedBuffers();
    used.stayOnWhatIsShown();
    expect(used.bringOneOnScreen()).toBe(false);
  });

  it("are there to bring back once some were saved", () => {
    expect(new SavedBuffers().hasBuffers()).toBe(false);
    const saved = new SavedBuffers();
    saved.load();
    saved.save({ buffers: [], current: -1 });
    expect(new SavedBuffers().hasBuffers()).toBe(false);
    saved.save(session);
    expect(new SavedBuffers().hasBuffers()).toBe(true);
  });

  it.each(["not json", "{}", '{"buffers":"x","current":0}', '{"buffers":[]}'])(
    "are nothing when the browser holds %s",
    (stored) => {
      localStorage.setItem("web-shell.buffers", stored);
      expect(new SavedBuffers().load()).toBeUndefined();
    },
  );
});

describe("the saved buffers of two tabs", () => {
  const clean = { kind: "text", saved: { name: "notes", path: "/notes", point: 0 } };
  const draftOf = (text: string) => ({ kind: "text", saved: { ...clean.saved, text } });
  const other = { kind: "text", saved: { name: "todo", path: "/todo", point: 0 } };
  const holding = (...buffers: { kind: string; saved: unknown }[]) => ({ buffers, current: 0 });

  function openTab(): SavedBuffers {
    const tab = new SavedBuffers();
    tab.load();
    return tab;
  }

  it("keep the unsaved text of the other tab", () => {
    const [first, second] = [openTab(), openTab()];
    first.save(holding(draftOf("mine")));
    second.save(holding(other));
    second.save(holding(other));
    expect(new SavedBuffers().load()).toEqual(holding(other, draftOf("mine")));
  });

  it("keep it where this tab has the same file open unchanged", () => {
    const [first, second] = [openTab(), openTab()];
    first.save(holding(draftOf("mine")));
    second.save(holding(clean, other));
    expect(new SavedBuffers().load()).toEqual(holding(draftOf("mine"), other));
  });

  it("keep both a draft and a Files buffer on the folder the draft is named after", async () => {
    const on = new FilesOnAFakeDisk();
    on.shell.disk.holds("/notes", []);
    await on.install();
    on.manage({ show: "thisFolder", targetId: "local", path: "/notes" });
    const files = { kind: "files", saved: on.kindOfBuffer().saved!(on.buffer) };
    expect(files.saved).not.toHaveProperty("path");
    const [first, second] = [openTab(), openTab()];
    first.save(holding(draftOf("mine")));
    second.save(holding(files));
    expect(new SavedBuffers().load()).toEqual(holding(files, draftOf("mine")));
  });

  it("forget it once its own tab saved the file", () => {
    const [first, second] = [openTab(), openTab()];
    first.save(holding(draftOf("mine")));
    second.save(holding(other));
    first.save(holding(clean));
    second.save(holding(other));
    expect(new SavedBuffers().load()).toEqual(holding(other));
  });

  it("forget the text this tab brought back and then saved to its file", () => {
    openTab().save(holding(draftOf("mine")));
    openTab().save(holding(clean));
    expect(new SavedBuffers().load()).toEqual(holding(clean));
  });

  it("are gone for both once one of them logs out", () => {
    const [first, second] = [openTab(), openTab()];
    const stop = second.followLogOutInAnotherTab();
    second.save(holding(draftOf("mine")));
    first.drop();
    window.dispatchEvent(new StorageEvent("storage", { key: "web-shell.buffers", newValue: null }));
    second.save(holding(draftOf("mine")));
    stop();
    expect(new SavedBuffers().load()).toBeUndefined();
  });
});

describe("the names of unsaved text", () => {
  it("are those of files with text, and of buffers with no file that hold some", () => {
    const saved = new SavedBuffers();
    saved.load();
    const texts = [
      { name: "clean", path: "/clean" },
      { name: "emptied", path: "/emptied", text: "" },
      { name: "*scratch*", text: "" },
      { name: "loose", text: "words" },
    ];
    saved.save({ buffers: texts.map((text) => ({ kind: "text", saved: text })), current: 0 });
    expect(new SavedBuffers().unsaved()).toEqual([
      { name: "emptied", path: "/emptied" },
      { name: "loose", path: undefined },
    ]);
  });
});

describe("a page that leaves", () => {
  it("keeps the buffers, until it stops listening", () => {
    const keepSession = vi.fn();
    const stop = keepBuffersWhenPageLeaves({ keepSession });
    window.dispatchEvent(new Event("pagehide"));
    expect(keepSession).toHaveBeenCalledOnce();
    stop();
    window.dispatchEvent(new Event("pagehide"));
    expect(keepSession).toHaveBeenCalledOnce();
  });
});
